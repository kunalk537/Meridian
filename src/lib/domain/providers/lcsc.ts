/**
 * JLCPCB / LCSC connector — live and keyless.
 *
 * Stock, price and parametric specs come from the public JLCSearch API
 * (jlcsearch.tscircuit.com). CAD is matched separately; see ../kicad.ts.
 *
 * part_id is the LCSC product code (e.g. C15742).
 */
import { toResult } from "../../catalog/db";
import { catalog } from "../../catalog/sync";
import { CATEGORIES, categoryById, categoryForSection, type CategoryId } from "../categories";
import type {
  Capability, ComponentDetails, ComponentResult, Offer, PriceBreak, SearchQuery,
} from "../models";
import { parseQuery } from "../query";
import { normalizeSpecs, type NormSpecs, numericSpec } from "../specs";
import { formatQty } from "../units";
import { Provider, ProviderError } from "./base";

const JLCSEARCH_BASE = "https://jlcsearch.tscircuit.com";
const HEADERS = { "User-Agent": "Meridian/0.1 (component search)" };
const CACHE_MS = 5 * 60_000;
const CACHE_MAX = 400;

type Row = Record<string, unknown>;

const cache = new Map<string, { at: number; value: Promise<unknown> }>();

/** Short-lived memo so refining a search doesn't hammer a free public API. */
export async function cachedJson(url: string): Promise<unknown> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = (async () => {
    let resp: Response;
    try {
      resp = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new ProviderError(`${new URL(url).host} unreachable: ${e instanceof Error ? e.message : e}`);
    }
    if (!resp.ok) throw new ProviderError(`${new URL(url).host} returned ${resp.status}`);
    return resp.json();
  })();
  cache.set(url, { at: Date.now(), value });
  value.catch(() => cache.delete(url));
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return value;
}

export function normalizeLcscCode(partId: string): string {
  const m = /^C?(\d+)$/i.exec(partId.trim());
  if (!m) throw new ProviderError(`Invalid LCSC code ${JSON.stringify(partId)} (expected C<number>)`);
  return `C${m[1]}`;
}

/** Price arrives as a bare number, "1-9:7.16,10-29:6.30,104-:5.22", or legacy JSON. */
export function parsePriceBreaks(row: Row): PriceBreak[] {
  const raw = row.price ?? row.price1;
  if (typeof raw === "number") return raw > 0 ? [{ quantity: 1, unit_price: raw, currency: "USD" }] : [];
  if (typeof raw !== "string" || !raw) return [];
  const tiers: [number, number][] = raw.trim().startsWith("[")
    ? (JSON.parse(raw) as Row[]).map((t) => [Number(t.qFrom), Number(t.price)])
    : raw.split(",").map((t) => {
        const [range, price] = t.split(":");
        return [parseInt(range, 10), parseFloat(price)];
      });
  const out: PriceBreak[] = [];
  for (const [quantity, unit_price] of tiers) {
    if (!Number.isFinite(quantity) || !Number.isFinite(unit_price)) continue;
    // Upstream sometimes splits a tier without changing the price.
    if (out.length && out[out.length - 1].unit_price === unit_price) continue;
    out.push({ quantity, unit_price, currency: "USD" });
  }
  return out;
}

function attributes(row: Row): Record<string, string> {
  if (typeof row.attributes !== "string") return {};
  try {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(JSON.parse(row.attributes) as Row)) {
      if (typeof v === "string" && v && v !== "-") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

/** Numeric columns some parametric endpoints provide directly. */
function knownNumbers(cat: CategoryId | null, r: Row): NormSpecs {
  const n: NormSpecs = {};
  const set = (k: keyof NormSpecs, min: unknown, max: unknown, unit: string) => {
    const v = numericSpec(min, max, unit);
    if (v) n[k] = v;
  };
  if (cat === "mosfet") {
    set("vds", r.drain_source_voltage, undefined, "V");
    set("id", r.continuous_drain_current, undefined, "A");
  } else if (cat === "resistor") set("resistance", r.resistance, undefined, "Ω");
  else if (cat === "capacitor") {
    set("capacitance", r.capacitance_farads, undefined, "F");
    set("vrating", r.voltage_rating, undefined, "V");
  } else if (cat === "mcu") {
    set("flash", r.flash_size_bytes, undefined, "B");
    set("ram", r.ram_size_bytes, undefined, "B");
    set("clock", r.cpu_speed_hz, undefined, "Hz");
    set("gpio", r.gpio_count, undefined, "");
  } else if (cat === "usbc") set("pins", r.number_of_contacts, undefined, "");
  else if (cat === "boost" || cat === "buckboost") {
    set("vin", r.input_voltage_min, r.input_voltage_max, "V");
    set("iout", r.output_current_max, undefined, "A");
    set("fsw", r.switching_frequency, undefined, "Hz");
  }
  return n;
}

/** Feature flags become specs so "with CAN" can be checked. */
function flagSpecs(r: Row): Record<string, string> {
  const names = Object.entries(r)
    .filter(([k, v]) => k.startsWith("has_") && v === true)
    .map(([k]) => k.slice(4).toUpperCase().replace("_", " "));
  return names.length ? { Interfaces: names.join(", ") } : {};
}

export class LcscProvider extends Provider {
  readonly name = "lcsc";
  readonly displayName = "JLCPCB / LCSC";
  readonly capabilities: ReadonlySet<Capability> = new Set([
    "search", "details", "pricing", "availability", "datasheet",
  ] as Capability[]);

  isConfigured(): boolean {
    return true;
  }

  private async rows(path: string, params: Record<string, string>): Promise<Row[]> {
    const url = new URL(JLCSEARCH_BASE + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const data = (await cachedJson(url.toString())) as Row;
    const list = Object.values(data).find(Array.isArray);
    return (list ?? []) as Row[];
  }

  private text(q: string): Promise<Row[]> {
    return this.rows("/api/search", { q, limit: "50" });
  }

  private map(row: Row, cat: CategoryId | null): ComponentResult | null {
    if (!row.lcsc) return null;
    const code = `C${row.lcsc}`;
    const specs = { ...attributes(row), ...flagSpecs(row) };
    if (typeof row.cpu_core === "string") specs.Core = row.cpu_core;
    const description = ((row.description as string) || "").replace(/\s+ROHS$/, "") || null;
    return {
      mpn: (row.mfr as string) || code,
      manufacturer: (row.manufacturer as string) ?? null,
      description,
      category: (row.subcategory as string) || categoryById(cat)?.label || null,
      package: row.package && row.package !== "-" ? (row.package as string).replace(/^插件/, "THT") : null,
      datasheet_url: `https://www.lcsc.com/datasheet/${code}.pdf`,
      offers: [{
        provider: this.name,
        part_id: code,
        product_url: `https://www.lcsc.com/product-detail/${code}.html`,
        stock: typeof row.stock === "number" ? row.stock : null,
        price_breaks: parsePriceBreaks(row),
        // Only a lookup by LCSC number is checked against JLCPCB; the rest is an older snapshot.
        ...(row.price_checked_at ? {} : { approx: true }),
      }],
      specifications: specs,
      norm: normalizeSpecs(cat, specs, description, knownNumbers(cat, row)),
      basic: row.is_basic === true,
    };
  }

  /** Turn the parsed intent into the few upstream calls most likely to contain the answer. */
  private plan(query: SearchQuery): Promise<Row[]>[] {
    const p = query.parsed ?? parseQuery(query.keyword);
    if (p.mpn) {
      if (/^C\d{4,}$/i.test(p.mpn)) return [this.rows("/components/list.json", { search: p.mpn, full: "true" })];
      return [this.byMpn(p.mpn)];
    }
    if (p.phrase) return [this.text(p.phrase)];
    const cat = categoryById(p.category);
    if (!cat) return [this.loose(query.keyword)];

    const v = (spec: string) => p.constraints.find((c) => c.spec === spec);
    const txt = (label: string) => p.constraints.find((c) => c.label === label)?.display;
    const compact = (spec: string) => {
      const c = v(spec);
      return c ? formatQty(c.value!, c.unit!).replace(" ", "").replace("µ", "u") : "";
    };
    const calls: Promise<Row[]>[] = [];

    if (cat.endpoint) {
      const f: Record<string, string> = {};
      const pkg = txt("Package");
      if (pkg && /^\d{4}$/.test(pkg)) f.package = pkg;
      if (cat.id === "resistor" && v("resistance")) f.resistance = String(v("resistance")!.value);
      if (cat.id === "capacitor" && v("capacitance")) f.capacitance = String(v("capacitance")!.value);
      if (cat.id === "mosfet") {
        if (v("vds")) {
          f.drain_source_voltage_min = String(v("vds")!.value);
          f.drain_source_voltage_max = String(v("vds")!.value! * 2.5);
        }
        if (v("id")) f.continuous_drain_current_min = String(v("id")!.value);
      }
      if (cat.id === "mcu") {
        if (txt("CAN")) f.has_can = "true";
        if (txt("USB")) f.has_usb = "true";
        if (v("flash")) f.flash_min = String(v("flash")!.value);
        if (v("ram")) f.ram_min = String(v("ram")!.value);
      }
      calls.push(this.rows(`/${cat.endpoint}/list.json`, f));
    }

    // Text search ANDs its words, so ask narrowly and broadly.
    const words = [
      cat.id === "mosfet" ? [txt("Channel"), compact("vds")] : [],
      ["buck", "boost", "buckboost"].includes(cat.id) ? [compact("iout")] : [],
      cat.id === "ldo" ? [compact("vout")] : [],
      ["resistor"].includes(cat.id) ? [compact("resistance"), txt("Package")] : [],
      ["capacitor"].includes(cat.id) ? [compact("capacitance"), compact("vrating"), txt("Dielectric"), txt("Package")] : [],
      cat.id === "inductor" ? [compact("inductance")] : [],
      cat.id === "crystal" ? [compact("freq")] : [],
    ].flat().filter(Boolean);
    if (words.length) calls.push(this.text([cat.phrases[0], ...words].join(" ")));
    const vout = compact("vout");
    if (cat.id === "buck" && vout) calls.push(this.text(`${cat.phrases[0]} ${vout}`));
    for (const phrase of cat.phrases) calls.push(this.text(phrase));
    return calls;
  }

  /** Exact number, then progressively shorter stems (drops reel/temperature suffixes). */
  private async byMpn(mpn: string): Promise<Row[]> {
    for (let s = mpn; s.length >= 5 && s.length >= mpn.length - 5; s = s.slice(0, -1)) {
      const rows = await this.text(s);
      const hits = rows.filter((r) => String(r.mfr).toUpperCase().includes(s.toUpperCase()));
      if (hits.length) return hits;
      if (rows.length && s === mpn) return rows;
    }
    return [];
  }

  /** Unrecognised wording: drop trailing words until something matches. */
  private async loose(keyword: string): Promise<Row[]> {
    let words = keyword.split(/[\s,;]+/).filter((w) => w.length > 1).slice(0, 6);
    while (words.length) {
      const rows = await this.text(words.join(" "));
      if (rows.length) return rows;
      words = words.slice(0, -1);
    }
    return [];
  }

  async search(query: SearchQuery): Promise<ComponentResult[]> {
    const parsed = query.parsed ?? parseQuery(query.keyword);
    const cat = parsed.category;
    const settled = await Promise.allSettled(this.plan({ ...query, parsed }));
    const good = settled.filter((s): s is PromiseFulfilledResult<Row[]> => s.status === "fulfilled");
    if (!good.length) throw (settled[0] as PromiseRejectedResult).reason;

    const byCode = new Map<string, ComponentResult>();
    for (const row of good.flatMap((g) => g.value)) {
      const part = this.map(row, cat);
      if (!part) continue;
      const code = part.offers[0].part_id;
      const prev = byCode.get(code);
      // Parametric rows are fetched first and carry labelled specs; keep those.
      if (!prev) byCode.set(code, part);
    }
    const accept = parsed.mpn ? undefined : categoryById(cat)?.accept;
    return [...byCode.values()].filter((r) => {
      if (accept && !accept.test(`${r.description ?? ""} ${r.category ?? ""} ${Object.values(r.specifications ?? {}).join(" ")}`)) return false;
      if (query.manufacturer && !r.manufacturer?.toLowerCase().includes(query.manufacturer.toLowerCase())) return false;
      return !(query.in_stock_only && !(r.offers[0].stock ?? 0));
    });
  }

  async fetchDetails(partId: string): Promise<ComponentDetails> {
    const code = normalizeLcscCode(partId);
    const db = catalog();
    const known = db?.part(code);
    if (known) {
      // Specs from the catalogue, price and stock as of now.
      const part = toResult(known, db!.created);
      const late = new Promise<null>((r) => setTimeout(r, 6000, null));
      const live = await Promise.race([this.fetchPricing(code).catch(() => null), late]);
      if (live && !live.approx && live.price_breaks.length) part.offers = [live];
      return { ...part, specifications: { ...part.specifications, "JLCPCB assembly": ["Extended part", "Preferred extended part", "Basic part"][known.tier] } };
    }
    const rows = await this.rows("/components/list.json", { search: code, full: "true" });
    const row = rows.find((r) => `C${r.lcsc}` === code);
    if (!row) throw new ProviderError(`LCSC part ${code} not found`);
    const text = `${row.subcategory ?? ""} ${row.description ?? ""}`;
    const cat = categoryById(categoryForSection(String(row.subcategory ?? ""))) ?? CATEGORIES.find((c) => c.accept?.test(text) && c.match.test(text)) ?? CATEGORIES.find((c) => c.accept?.test(text));
    const base = this.map(row, cat?.id ?? null)!;

    // The parametric endpoint has labelled specs, when this part is in it.
    let labelled: Record<string, string> = {};
    if (cat?.endpoint) {
      const list = await this.rows(`/${cat.endpoint}/list.json`, { search: String(row.mfr) }).catch(() => []);
      const same = list.find((r) => r.lcsc === row.lcsc);
      if (same) labelled = { ...attributes(same), ...flagSpecs(same) };
    }

    return {
      ...base,
      specifications: {
        ...base.specifications, ...labelled,
        "JLCPCB assembly": row.is_basic ? "Basic part" : row.is_preferred ? "Preferred extended part" : "Extended part",
      },
      norm: normalizeSpecs(cat?.id ?? null, labelled, base.description, base.norm),
    };
  }

  async fetchPricing(partId: string): Promise<Offer> {
    const code = normalizeLcscCode(partId);
    const rows = await this.rows("/components/list.json", { search: code, full: "true" });
    const row = rows.find((r) => `C${r.lcsc}` === code);
    if (!row) throw new ProviderError(`LCSC part ${code} not found`);
    return this.map(row, null)!.offers[0];
  }

  async fetchDatasheet(partId: string): Promise<string | null> {
    return `https://www.lcsc.com/datasheet/${normalizeLcscCode(partId)}.pdf`;
  }
}
