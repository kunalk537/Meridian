/** Searches the local catalogue: whole families at once, with facets and true totals. */
import { categoryById, SPEC_LABEL, SPECS } from "../domain/categories";
import type { ComponentResult } from "../domain/models";
import type { ParsedQuery } from "../domain/query";
import { explain, score, tester, unitPrice } from "../domain/rank";
import { formatQty, parseQuantity } from "../domain/units";
import { type Catalog, mpnKey, type Row, toResult } from "./db";

/** Facet key → chosen values. Keys: maker, package, attr:<name>, spec:<key> (["low", "high"]). */
export type Filters = Record<string, string[]>;
export interface Sort { by: string; dir: "asc" | "desc" }

export type Facet =
  | { key: string; label: string; kind: "choice"; options: { value: string; count: number }[] }
  | { key: string; label: string; kind: "range"; unit: string; low: string; high: string };

export interface CatalogHits {
  results: ComponentResult[];
  /** Parts that fail nothing (some may leave a spec unstated). */
  total: number;
  /** Of those, parts confirmed on every point. */
  confirmed: number;
  considered: number;
  facets: Facet[];
  notes: string[];
  /** The part number searched for is in the catalogue. */
  found: boolean;
}

export const lexicon = (db: Catalog) => ({ knows: (w: string) => db.knows(w), makersFor: (p: string) => db.makersFor(p) });

function candidates(db: Catalog, q: ParsedQuery): { rows: Row[]; notes: string[]; found: boolean } {
  if (q.mpn) {
    if (/^c\d{4,}$/i.test(q.mpn)) { const p = db.part(q.mpn); if (p) return { rows: [p], notes: [], found: true }; }
    let rows = db.byPrefix(q.mpn);
    if (rows.length) return { rows, notes: [], found: true };
    const key = mpnKey(q.mpn);
    // A distributor's suffix ("-ND", "TR") may be longer than the maker's number.
    for (let cut = 1; cut <= 4 && key.length - cut >= 6; cut++) {
      rows = db.byPrefix(key.slice(0, -cut)).filter((r) => mpnKey(r.mpn).length <= key.length);
      if (rows.length) return { rows, notes: [`No exact listing for ${q.mpn}; showing ${rows[0].mpn.slice(0, 40)} and variants.`], found: false };
    }
    rows = db.bySimilar(q.mpn);
    if (rows.length) return { rows, notes: rows.some((r) => mpnKey(r.mpn).includes(key)) ? [] : [`Nothing in stock is numbered ${q.mpn}; showing the closest numbers.`], found: rows.some((r) => mpnKey(r.mpn).includes(key)) };
    rows = db.text([q.mpn]);
    return { rows, notes: [], found: false };
  }
  const cat = categoryById(q.category);
  if (cat) {
    let rows = db.sections.filter((s) => cat.sub.test(s.name)).flatMap((s) => db.section(s.id));
    if (cat.need) {
      const [label, display, pattern] = cat.need;
      const test = tester({ id: "need", label, display, op: "text", pattern });
      rows = rows.filter((r) => test(r).status === "pass");
    }
    return { rows, notes: rows.length ? [] : [`JLCPCB has no ${cat.label.toLowerCase()} in stock.`], found: true };
  }
  const words = (q.phrase ?? q.raw).split(/[\s,;]+/).filter((w) => w.length > 1);
  if (!words.length) return { rows: [], notes: [], found: true };
  const every = db.text(words);
  if (every.length) return { rows: every, notes: [], found: true };
  // Not every word occurs together: use the largest subset that does.
  const known = words.filter((w) => db.knows(w));
  for (let drop = 0; drop < known.length; drop++) {
    const kept = known.filter((_, i) => i !== known.length - 1 - drop);
    const rows = kept.length ? db.text(kept) : [];
    if (rows.length) return { rows, notes: [`No part mentions all of “${words.join(" ")}”; showing matches for “${kept.join(" ")}”.`], found: true };
  }
  const rows = known.length ? db.text(known, false) : [];
  return { rows, notes: rows.length ? [`Showing parts that mention any of: ${known.join(", ")}.`] : [], found: true };
}

const bound = (text: string, unit: string): number | null => {
  const t = text.trim().replace(/u(?=\D*$)/, "µ");
  if (!t) return null;
  const q = parseQuantity(t) ?? parseQuantity(t + (unit === "V/s" ? "V/µs" : unit === "m" ? "mm" : unit));
  return q && q.unit === unit ? q.max : Number.isFinite(+t) ? +t : null;
};

function filterTests(filters: Filters, qty: number): Map<string, (r: Row) => boolean> {
  const tests = new Map<string, (r: Row) => boolean>();
  for (const [key, values] of Object.entries(filters)) {
    if (!values?.some(Boolean)) continue;
    if (key === "stock") tests.set(key, (r) => r.stock >= qty);
    else if (key === "price") {
      const [lo, hi] = [0, 1].map((i) => parseFloat((values[i] ?? "").replace("$", "")));
      tests.set(key, (r) => { const p = unitPrice(r, qty); return p !== null && !(p < lo) && !(p > hi); });
    } else if (key === "maker") tests.set(key, (r) => values.includes(r.maker));
    else if (key === "package") tests.set(key, (r) => values.includes(r.pkg));
    else if (key === "section") tests.set(key, (r) => values.includes(r.section.name));
    else if (key.startsWith("attr:")) {
      const name = key.slice(5);
      tests.set(key, (r) => r.attrs.some((a) => a.name === name && a.text.split(", ").some((t) => values.includes(t))));
    } else if (key.startsWith("spec:")) {
      const k = key.slice(5), unit = SPECS[k]?.unit;
      if (unit === undefined) continue;
      const lo = bound(values[0] ?? "", unit), hi = bound(values[1] ?? "", unit);
      if (lo === null && hi === null) continue;
      tests.set(key, (r) => { const s = r.norm[k]; return Boolean(s) && (lo === null || s!.max >= lo * 0.999) && (hi === null || s!.min <= hi * 1.001); });
    }
  }
  return tests;
}

const NO_FACET = /^(Features|Operating Temperature|Level of Protection|Safety Certification|Pin Structure|Holes Structure|Test Current)$/;

function facetsOf(all: Row[], tests: Map<string, (r: Row) => boolean>, q: ParsedQuery): Facet[] {
  // Each facet counts parts passing every *other* filter, so its options stay switchable.
  const without = (key: string) => (tests.size && tests.has(key) ? all.filter((r) => [...tests].every(([k, t]) => k === key || t(r))) : passing);
  const passing = tests.size ? all.filter((r) => [...tests.values()].every((t) => t(r))) : all;
  const top = (rows: Row[], get: (r: Row) => string[], n: number) => {
    const m = new Map<string, number>();
    for (const r of rows) for (const v of get(r)) if (v) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([value, count]) => ({ value, count }));
  };
  const out: Facet[] = [];
  const choice = (key: string, label: string, get: (r: Row) => string[], n = 40) => {
    const options = top(without(key), get, n);
    if (options.length > 1 || tests.has(key)) out.push({ key, label, kind: "choice", options });
  };
  if (!q.category) choice("section", "Type", (r) => [r.section.name]);
  const cat = categoryById(q.category);
  for (const k of cat?.columns ?? []) {
    const vals = without(`spec:${k}`).map((r) => r.norm[k]).filter((s) => s !== undefined);
    if (vals.length < 2) continue;
    let low = Infinity, high = -Infinity;
    for (const s of vals) { low = Math.min(low, s!.min); high = Math.max(high, s!.max); }
    if (low < high) out.push({ key: `spec:${k}`, label: SPEC_LABEL[k], kind: "range", unit: SPECS[k].unit, low: formatQty(low, SPECS[k].unit), high: formatQty(high, SPECS[k].unit) });
  }
  choice("package", "Package", (r) => [r.pkg]);
  choice("maker", "Manufacturer", (r) => [r.maker]);
  const names = new Map<string, Set<string>>();
  const seen = new Map<string, number>();
  for (const r of passing.slice(0, 20_000)) for (const a of r.attrs) {
    if (a.unit !== undefined || NO_FACET.test(a.name)) continue;
    seen.set(a.name, (seen.get(a.name) ?? 0) + 1);
    let set = names.get(a.name);
    if (!set) names.set(a.name, (set = new Set()));
    if (set.size < 60) for (const t of a.text.split(", ")) set.add(t);
  }
  const base = Math.min(passing.length, 20_000);
  const wanted = [...names].filter(([n, set]) => tests.has(`attr:${n}`) || (set.size > 1 && set.size < 60 && seen.get(n)! >= base * 0.3))
    .sort((a, b) => seen.get(b[0])! - seen.get(a[0])!).slice(0, 8);
  for (const [name] of wanted) choice(`attr:${name}`, name, (r) => r.attrs.filter((a) => a.name === name).flatMap((a) => a.text.split(", ")), 24);
  return out;
}

export function searchCatalog(db: Catalog, q: ParsedQuery, opts: { qty: number; limit: number; filters?: Filters; sort?: Sort | null; facets?: boolean }): CatalogHits {
  const { rows, notes, found } = candidates(db, q);
  const scored = score(q.exclude ? rows.filter((r) => r.mpn !== q.exclude) : rows, q, opts.qty);
  const fits = scored.filter((s) => !s.fails);
  // With no full match, the least-wrong parts are more use than an empty page.
  const least = scored[0]?.fails ?? 0;
  let pool = fits.length ? fits : scored.filter((s) => s.fails === least);
  const tests = filterTests(opts.filters ?? {}, opts.qty);
  const facets = opts.facets === false ? [] : facetsOf(pool.map((s) => s.item), tests, q);
  if (tests.size) pool = pool.filter((s) => [...tests.values()].every((t) => t(s.item)));

  const sort = opts.sort;
  if (sort) {
    const dir = sort.dir === "desc" ? -1 : 1;
    const val = (r: Row): number | string | null =>
      sort.by === "price" ? unitPrice(r, opts.qty) : sort.by === "stock" ? r.stock : sort.by === "mpn" ? r.mpn : (dir < 0 ? r.norm[sort.by]?.max : r.norm[sort.by]?.min) ?? null;
    pool = pool.map((s) => ({ s, v: val(s.item) })).sort((a, b) => (a.s.unknown ? 1 : 0) - (b.s.unknown ? 1 : 0) || (a.v === null ? 1 : 0) - (b.v === null ? 1 : 0) || (a.v! < b.v! ? -dir : a.v! > b.v! ? dir : 0)).map((x) => x.s);
  }

  // The same part is sometimes listed twice (cut tape and reel): show one line, both offers.
  const page = new Map<string, ComponentResult>();
  for (const { item } of pool) {
    const key = `${item.mpn}|${item.maker}`.toUpperCase();
    const twin = page.get(key);
    if (twin) { twin.offers.push(...toResult(item, db.created).offers); continue; }
    if (page.size >= opts.limit) break;
    page.set(key, { ...toResult(item, db.created), match: explain(item, q, opts.qty) });
  }
  const live = pool.filter((s) => !s.fails);
  return {
    results: [...page.values()], total: live.length, confirmed: live.filter((s) => !s.unknown).length,
    considered: rows.length, facets, notes, found,
  };
}
