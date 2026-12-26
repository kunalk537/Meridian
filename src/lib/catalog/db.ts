/**
 * The local parts catalogue: one SQLite file with every part JLCPCB/LCSC has in
 * stock, its full attribute list and two text indexes. Built by sync.ts and
 * replaced as a whole when a newer edition is published.
 */
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { categoryForSection, isPower, SPECS, specForAttr, type CategoryId } from "../domain/categories";
import type { ComponentResult, PriceBreak } from "../domain/models";
import type { NormSpec, NormSpecs } from "../domain/specs";
import { formatQty, formatRange, parseQuantity } from "../domain/units";
import { type Attr, english } from "./attributes";

export const SCHEMA_VERSION = "4";

/** Loaded at run time so the bundler never tries to resolve it. */
export function sqlite(): typeof import("node:sqlite") | null {
  return (process as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule?.("node:sqlite") as typeof import("node:sqlite") | null ?? null;
}

export const mpnKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

export interface Section { id: number; group: string; name: string; category: CategoryId | null; count: number }

/** One catalogue part, in the shape the ranker reads directly. */
export interface Row {
  id: number;
  mpn: string;
  maker: string;
  pkg: string;
  section: Section;
  description: string;
  datasheet: string;
  prices: PriceBreak[];
  stock: number;
  /** 2 basic, 1 preferred, 0 extended */
  tier: number;
  attrs: Attr[];
  norm: NormSpecs;
}

type Raw = { lcsc: number; mpn: string; mfr: string; pkg: string; sec: number; descr: string; ds: string; price: string; stock: number; tier: number; joints: number; attrs: string };

const RANGED = new Set(["supply", "vin", "vout", "vcm"]);

export class Catalog {
  readonly sections: Section[];
  readonly created: string;
  readonly total: number;
  /** Lower-cased maker name → parts listed. */
  readonly makers: Map<string, number>;
  private attrs: (Attr | undefined)[] = [];
  private loaded = new Map<number, Row[]>();
  private extra = new Map<number, Attr>();
  private byId: Map<number, Section>;
  private st: Record<"section" | "part" | "prefix" | "tri" | "fts" | "has", StatementSync>;

  constructor(readonly path: string, private db: DatabaseSync) {
    const meta = Object.fromEntries((db.prepare("SELECT k, v FROM meta").all() as { k: string; v: string }[]).map((r) => [r.k, r.v]));
    if (meta.schema !== SCHEMA_VERSION) throw new Error("catalogue was built by another version");
    this.created = meta.created;
    this.total = Number(meta.total);
    this.sections = (db.prepare("SELECT id, grp, name, n FROM section").all() as { id: number; grp: string; name: string; n: number }[])
      .map((s) => ({ id: s.id, group: s.grp, name: s.name.replace(/\bWi Fi\b/, "Wi-Fi").replace(/\bZig Bee\b/, "Zigbee").replace(/\bSi C\b/, "SiC"), count: s.n, category: categoryForSection(s.name) }));
    this.byId = new Map(this.sections.map((s) => [s.id, s]));
    for (const r of db.prepare("SELECT id, name, text, unit, min, max FROM attr").all() as { id: number; name: string; text: string; unit: string | null; min: number; max: number }[])
      this.attrs[r.id] = r.unit === null ? { name: r.name, text: r.text } : { name: r.name, text: r.text, unit: r.unit, min: r.min, max: r.max };
    this.makers = new Map((db.prepare("SELECT name, n FROM maker").all() as { name: string; n: number }[]).map((m) => [m.name.toLowerCase(), m.n]));
    const cols = "p.lcsc, p.mpn, p.mfr, p.pkg, p.sec, p.descr, p.ds, p.price, p.stock, p.tier, p.joints, p.attrs";
    this.st = {
      section: db.prepare(`SELECT ${cols} FROM part p WHERE sec = ?`),
      part: db.prepare(`SELECT ${cols} FROM part p WHERE lcsc = ?`),
      prefix: db.prepare(`SELECT ${cols} FROM part p WHERE key >= ? AND key < ? ORDER BY stock DESC LIMIT ?`),
      tri: db.prepare("SELECT p.lcsc, p.key FROM (SELECT rowid AS r FROM tri WHERE tri MATCH ? LIMIT 30000) JOIN part p ON p.id = r"),
      fts: db.prepare(`SELECT ${cols} FROM (SELECT rowid AS r FROM fts WHERE fts MATCH ? LIMIT ?) JOIN part p ON p.id = r`),
      has: db.prepare("SELECT rowid FROM fts WHERE fts MATCH ? LIMIT 1"),
    };
  }

  close() { this.loaded.clear(); this.db.close(); }


  private row(r: Raw): Row {
    const section = this.byId.get(r.sec)!;
    const attrs = (JSON.parse(r.attrs) as number[]).map((id) => this.attrs[id]).filter((a): a is Attr => a !== undefined);
    const extra = this.extra.get(r.lcsc);
    if (extra) attrs.push(extra);
    const norm = normalize(attrs, section.category, r.descr, r.joints);
    // 74LVC2G08: the digit before G is how many gates are inside.
    const gates = section.category === "gate" && !norm.channels ? /74[A-Z]+([123])G/i.exec(r.mpn) : null;
    if (gates) norm.channels = count(+gates[1]);
    return {
      id: r.lcsc, mpn: r.mpn, maker: r.mfr, pkg: r.pkg === "-" ? "" : /[^\x00-\x7f]/.test(r.pkg) ? english(r.pkg) : r.pkg, section, description: r.descr, datasheet: r.ds,
      prices: (JSON.parse(r.price) as [number, number][]).map(([quantity, unit_price]) => ({ quantity, unit_price, currency: "USD" })),
      stock: r.stock, tier: r.tier, attrs, norm,
    };
  }

  /** Every part of a section; the most recently used sections stay in memory. */
  section(id: number): Row[] {
    let rows = this.loaded.get(id);
    if (rows) this.loaded.delete(id);
    else rows = (this.st.section.all(id) as Raw[]).map((r) => this.row(r));
    this.loaded.set(id, rows);
    let held = 0;
    for (const [k, v] of [...this.loaded].reverse()) if ((held += v.length) > 180_000 && k !== id) this.loaded.delete(k);
    return rows;
  }

  part(code: string): Row | null {
    const r = this.st.part.get(Number(code.replace(/^c/i, ""))) as Raw | undefined;
    return r ? this.row(r) : null;
  }

  /** This exact part number (or C-number) is in the catalogue. */
  has(mpn: string): boolean {
    return this.byPrefix(mpn, 40).some((r) => mpnKey(r.mpn) === mpnKey(mpn)) || (/^c\d+$/i.test(mpn) && this.part(mpn) !== null);
  }

  byPrefix(mpn: string, limit = 3000): Row[] {
    const k = mpnKey(mpn);
    return k ? (this.st.prefix.all(k, `${k}~`, limit) as Raw[]).map((r) => this.row(r)) : [];
  }

  /** Numbers that contain `mpn`, or failing that the closest ones to it. */
  bySimilar(mpn: string): Row[] {
    const k = mpnKey(mpn);
    if (k.length < 4) return [];
    const grams = [...new Set(Array.from({ length: k.length - 2 }, (_, i) => k.slice(i, i + 3)))];
    const find = (op: string) => this.st.tri.all(grams.map((g) => `"${g}"`).join(op)) as { lcsc: number; key: string }[];
    const load = (xs: { lcsc: number }[]) => xs.slice(0, 500).map((x) => this.part(String(x.lcsc))!);
    const inside = find(" AND ").filter((x) => x.key.includes(k));
    if (inside.length) return load(inside);
    const near = find(" OR ").filter((x) => grams.filter((g) => x.key.includes(g)).length >= Math.max(1, grams.length / 4)).map((x) => ({ ...x, d: Math.min(distance(k, x.key.slice(0, k.length)), distance(k, x.key.slice(0, k.length + 1)), distance(k, x.key.slice(0, k.length - 1)) + 0.5) }));
    const best = near.reduce((m, x) => Math.min(m, x.d), Infinity);
    return best <= Math.max(1.5, k.length * 0.25) ? load(near.filter((x) => x.d <= best + 0.5)) : [];
  }

  /** Full-text search over number, maker, section, description and attributes. */
  text(words: string[], all = true, limit = 6000): Row[] {
    const terms = words.flatMap((w) => w.split(/[^\p{L}\p{N}]+/u)).filter(Boolean).map((w) => `"${w}"`);
    return terms.length ? (this.st.fts.all(terms.join(all ? " AND " : " OR "), limit) as Raw[]).map((r) => this.row(r)) : [];
  }

  /** Adds a fact another source supplied, so later searches can test it. */
  enrich(id: number, attr: Attr) {
    this.extra.set(id, attr);
    for (const rows of this.loaded.values()) {
      const row = rows.find((r) => r.id === id);
      if (row && !row.attrs.some((a) => a.name === attr.name)) row.attrs.push(attr);
    }
  }

  knows(word: string): boolean {
    const w = word.replace(/[^\p{L}\p{N}]/gu, "");
    return w.length > 0 && Boolean(this.st.has.get(`"${w}"`));
  }

  /** Full names of the makers a word or phrase refers to. */
  makersFor(phrase: string): string[] {
    const w = phrase.toLowerCase();
    return [...this.makers].filter(([name, n]) => (n >= 5 || w.includes(" ")) && (name === w || name.startsWith(`${w} `) || name.startsWith(`${w}(`))).map(([name]) => name);
  }
}

/** Optimal-string-alignment distance (insert, delete, replace, swap). */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

const specOf = new WeakMap<Attr, Map<boolean, string | null>>();
const asSpec = new WeakMap<Attr, NormSpec>();

function normalize(attrs: Attr[], category: CategoryId | null, description: string, joints: number): NormSpecs {
  const out: NormSpecs = {};
  const power = isPower(category);
  let grid: RegExpExecArray | null = null;
  let adjustable = false;
  let perRow = 0;
  for (const a of attrs) {
    if (a.unit === undefined) {
      grid ??= /^(\d+)x(\d+)P?$/i.exec(a.text);
      if (a.name === "Output Type" && /adjustable/i.test(a.text)) adjustable = true;
      continue;
    }
    if (/^number of pins per row/i.test(a.name)) { perRow = a.max!; continue; }
    let known = specOf.get(a);
    if (!known) specOf.set(a, (known = new Map()));
    let key = known.get(power);
    if (key === undefined) known.set(power, (key = specForAttr(a.name, a.unit, category)));
    if (!key || out[key]) continue;
    let s = asSpec.get(a);
    if (!s) asSpec.set(a, (s = { min: a.min!, max: a.max!, unit: a.unit, text: a.text }));
    out[key] = s;
  }
  // The attribute table often keeps only the upper limit; the description has the range.
  for (const key of RANGED) {
    const s = out[key];
    if (!s || s.min !== s.max) continue;
    for (const m of description.matchAll(/(-?[\d.]+m?V?)~(-?[\d.]+m?V)(?![a-z])/gi)) {
      const q = parseQuantity(m[0]);
      if (q && q.unit === "V" && Math.abs(q.max - s.max) < 1e-6) { out[key] = { min: q.min, max: q.max, unit: "V", text: formatRange(q.min, q.max, "V") }; break; }
    }
    if (key === "vout" && adjustable && out[key]!.min === out[key]!.max) out[key] = { min: Math.min(1.25, s.max), max: s.max, unit: "V", text: `adjustable to ${formatQty(s.max, "V")}` };
  }
  if (grid) { out.rows ??= count(+grid[1]); out.pins = count(+grid[1] * +grid[2]); }
  else if (perRow) out.pins ??= count(perRow * (out.rows?.max ?? 1));
  if (joints > 0) out.pins ??= count(joints);
  return out;
}

const counts = new Map<number, NormSpec>();
function count(n: number): NormSpec {
  let s = counts.get(n);
  if (!s) counts.set(n, (s = { min: n, max: n, unit: "", text: String(n) }));
  return s;
}

const HIDDEN = /^(Basic\/Extended|Package|Manufacturer)$/;

/** Every attribute the catalogue holds, in reading order: headline specs first. */
export function specificationsOf(r: Row): Record<string, string> {
  const out: Record<string, string> = {};
  const order = Object.keys(SPECS);
  const pos = (a: Attr) => { const k = a.unit === undefined ? null : specForAttr(a.name, a.unit, r.section.category); return k ? order.indexOf(k) : 999; };
  for (const a of [...r.attrs].sort((x, y) => pos(x) - pos(y))) {
    if (HIDDEN.test(a.name)) continue;
    // Prefer the full range where the table only kept its upper end.
    const key = a.unit === "V" ? specForAttr(a.name, a.unit, r.section.category) : null;
    const wide = key ? r.norm[key] : undefined;
    out[a.name] = wide && wide.min !== wide.max && a.min === a.max && wide.max === a.max ? wide.text : a.text;
  }
  return out;
}

export function toResult(r: Row, asOf: string): ComponentResult {
  const code = `C${r.id}`;
  return {
    mpn: r.mpn, manufacturer: r.maker || null, description: r.description || null, category: r.section.name,
    package: r.pkg && r.pkg !== "-" ? r.pkg : null,
    datasheet_url: r.datasheet || null,
    offers: [{
      provider: "lcsc", part_id: code, product_url: `https://www.lcsc.com/product-detail/${code}.html`,
      stock: r.stock, price_breaks: r.prices, as_of: asOf,
    }],
    specifications: specificationsOf(r), norm: r.norm, basic: r.tier === 2, family: r.section.category ?? undefined,
  };
}
