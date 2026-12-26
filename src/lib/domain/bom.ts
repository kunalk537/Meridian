/** BOM import, matching and pricing. */
import { search } from "./coordinator";
import type { ComponentResult, Offer } from "./models";
import { getProvider } from "./providers/registry";
import { priceAt } from "./rank";
import type { BomRow } from "./bom-csv";

export interface BomMatch {
  row: BomRow;
  /** exact: the BOM named this part. suggested: picked by value and size. none: needs a person. */
  status: "exact" | "suggested" | "none";
  part: ComponentResult | null;
  reason: string;
}

const KIND: Record<string, string> = { R: "resistor", C: "capacitor", L: "inductor", FB: "ferrite bead" };

/** KiCad values are shorthand: "100n", "4u7", "4k7", "0R". */
export function passiveQuery(row: BomRow): string | null {
  const prefix = /^[A-Z]+/i.exec(row.ref ?? "")?.[0].toUpperCase() ?? "";
  const kind = KIND[prefix];
  if (!kind || !row.value) return null;
  const [first, ...rest] = row.value.trim().split(/[\s/,_]+/);
  let v = first.replace("µ", "u");
  if (prefix === "C" || prefix === "L") {
    const unit = prefix === "C" ? "F" : "H";
    v = v.replace(/^(\d+)([pnum])(\d+)$/i, "$1.$3$2").replace(/^([\d.]+)([pnum])$/i, `$1$2${unit}`);
    if (!new RegExp(`${unit}$`, "i").test(v)) return null;
  } else if (prefix === "R") {
    if (/^[\d.]+$/.test(v)) v += " ohm";
    else if (!/^\d+(\.\d+)?[RKM]\d*$|^[\d.]+(m|k)?(Ω|ohm|R)$/i.test(v)) return null;
  }
  const size = /(?:^|[^\d])(0201|0402|0603|0805|1206|1210|1812|2010|2512)(?=\D|$)/.exec(row.footprint ?? "")?.[1] ?? "";
  return [v, kind, size, ...rest].filter(Boolean).join(" ");
}

/** A bare value leaves ratings open; say which one the engineer has to check. */
function unstated(row: BomRow): string {
  const kind = /^[A-Z]+/i.exec(row.ref ?? "")?.[0].toUpperCase();
  if (kind === "C" && !/\d\s*V\b/i.test(row.value)) return ". Your BOM gives no voltage rating";
  if (kind === "L" && !/\d\s*m?A\b/i.test(row.value)) return ". Your BOM gives no current rating";
  return "";
}

async function matchRow(row: BomRow, build: number, providers?: string[] | null): Promise<BomMatch> {
  const qty = row.qty * build;
  const find = (keyword: string) =>
    search({ keyword, in_stock_only: false, max_results: 20 }, { qty, providers, live: 0 }).then((r) => r.results);

  if (row.lcsc && /^C\d+$/i.test(row.lcsc)) {
    const part = await getProvider("lcsc").fetchDetails(row.lcsc).catch(() => null);
    if (part) return { row, status: "exact", part, reason: `LCSC ${row.lcsc}` };
  }
  const passive = row.mpn ? null : passiveQuery(row);
  if (passive) {
    const good = (await find(passive)).filter((p) => p.match?.fit === "meets" && priceAt(p.offers, qty));
    const part = good.find((p) => p.basic) ?? good[0];
    return part
      ? { row, status: "suggested", part, reason: `Best match for "${passive}"${part.basic ? ", JLCPCB basic part" : ""}${unstated(row)}` }
      : { row, status: "none", part: null, reason: `Nothing in stock meets "${passive}"` };
  }
  const mpn = row.mpn || (/^(?=.*\d)[\w.\-+/]{4,}$/.test(row.value) ? row.value : "");
  if (!mpn) return { row, status: "none", part: null, reason: "No part number, and the value isn't specific enough" };
  const found = await find(mpn);
  const same = found.filter((p) => p.mpn.toUpperCase() === mpn.toUpperCase());
  if (same[0]) return { row, status: "exact", part: same[0], reason: "Part number matches" };
  const near = found.find((p) => p.mpn.toUpperCase().startsWith(mpn.toUpperCase()));
  if (near) return { row, status: "suggested", part: near, reason: `${near.mpn} is an orderable variant of ${mpn}` };
  return { row, status: "none", part: null, reason: `${mpn} wasn't found at your enabled sources` };
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

export function matchBom(rows: BomRow[], build: number, providers?: string[] | null): Promise<BomMatch[]> {
  return pool(rows, 4, (r) =>
    matchRow(r, build, providers).catch((e): BomMatch => ({ row: r, status: "none", part: null, reason: `Lookup failed: ${e instanceof Error ? e.message : e}` })));
}

export interface LineQuote {
  part_id: string;
  provider: string;
  need: number;
  stock: number | null;
  unit: number | null;
  /** Quantity actually ordered, after the distributor's minimum. */
  order_qty: number | null;
  total: number | null;
  offer: Offer | null;
  error?: string;
}

export function quoteLines(lines: { provider: string; part_id: string; need: number }[]): Promise<LineQuote[]> {
  return pool(lines, 6, async (l): Promise<LineQuote> => {
    try {
      const offer = await getProvider(l.provider).fetchPricing(l.part_id);
      const at = priceAt([offer], l.need);
      return { ...l, stock: offer.stock ?? null, unit: at?.unit ?? null, order_qty: at?.order_qty ?? null, total: at ? at.unit * at.order_qty : null, offer };
    } catch (e) {
      return { ...l, stock: null, unit: null, order_qty: null, total: null, offer: null, error: e instanceof Error ? e.message : String(e) };
    }
  });
}
