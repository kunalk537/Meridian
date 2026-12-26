/**
 * Checks parts against the constraints and orders them by fit. Nothing is a
 * black box: each part carries the checks that put it where it is.
 *
 * Works on `Item`, which both catalogue rows and supplier results satisfy, so a
 * whole family (80,000 resistors) is ranked by exactly the same rules as ten
 * results from a distributor.
 */
import type { Attr } from "../catalog/attributes";
import { categoryById } from "./categories";
import type { ComponentResult, Offer, PartMatch, PriceBreak } from "./models";
import type { Constraint, ParsedQuery } from "./query";
import type { NormSpecs } from "./specs";
import { formatQty, parseQuantity } from "./units";

export interface PricePoint { unit: number; order_qty: number; offer: Offer }

/** Cheapest way to get `qty` pieces, honouring minimum order quantities. */
export function priceAt(offers: Offer[], qty: number): PricePoint | null {
  let best: PricePoint | null = null;
  for (const offer of offers) {
    const breaks = offer.price_breaks.filter((b) => b.unit_price > 0).sort((a, b) => a.quantity - b.quantity);
    if (!breaks.length) continue;
    const order = Math.max(qty, breaks[0].quantity);
    const unit = breaks.filter((b) => b.quantity <= order).pop()!.unit_price;
    if (!best || unit * order < best.unit * best.order_qty) best = { unit, order_qty: order, offer };
  }
  return best;
}

export function totalStock(offers: Offer[]): number {
  return offers.reduce((n, o) => n + (o.stock ?? 0), 0);
}

export interface Item {
  mpn: string;
  maker: string;
  pkg: string;
  section: { name: string };
  description: string;
  attrs: Attr[];
  norm: NormSpecs;
  stock: number;
  tier: number;
  prices?: PriceBreak[];
  offers?: Offer[];
}

export function toItem(r: ComponentResult): Item {
  return {
    mpn: r.mpn, maker: r.manufacturer ?? "", pkg: r.package ?? "", section: { name: r.category ?? "" }, description: r.description ?? "",
    attrs: Object.entries(r.specifications ?? {}).map(([name, text]) => {
      const q = parseQuantity(text);
      return q ? { name, text, unit: q.unit, min: q.min, max: q.max } : { name, text };
    }),
    norm: r.norm ?? {}, stock: totalStock(r.offers), tier: r.basic ? 2 : 0, offers: r.offers,
  };
}

export function unitPrice(it: Item, qty: number): number | null {
  if (it.offers) return priceAt(it.offers, qty)?.unit ?? null;
  let unit: number | null = null;
  for (const b of it.prices ?? []) if (unit === null || b.quantity <= qty) unit = b.unit_price;
  return unit;
}

type Status = "pass" | "fail" | "unknown";
type Checked = { status: Status; actual: string | null };
const UNKNOWN: Checked = { status: "unknown", actual: null };
const FAIL: Checked = { status: "fail", actual: null };

/** Prepares a constraint once, then tests it against any number of parts. */
export function tester(c: Constraint): (it: Item) => Checked {
  if (c.op === "text") {
    const run = textTester(c);
    if (!c.not) return run;
    return (it) => { const r = run(it); return r.status === "pass" ? { status: "fail", actual: r.actual } : { status: "pass", actual: null }; };
  }
  const v = c.value!, v2 = c.value2;
  if (c.op === "any") {
    const inside = (lo: number, hi: number) => lo <= (v2 ?? v) * 1.01 && hi >= v * 0.99;
    return (it) => {
      let near: string | null = null;
      for (const k of ["supply", "vin"]) {
        const s = c.unit === "V" ? it.norm[k] : undefined;
        if (s && inside(s.min === s.max ? 0 : s.min, s.max)) return { status: "pass", actual: s.text };
      }
      for (const a of it.attrs) {
        if (a.unit !== c.unit) continue;
        if (inside(a.min!, a.max!)) return { status: "pass", actual: `${a.name}: ${a.text}` };
        near ??= `${a.name}: ${a.text}`;
      }
      return near ? { status: "fail", actual: near } : UNKNOWN;
    };
  }
  const eps = Math.abs(v) * (c.op === "eq" ? 0.01 : 0.02);
  return (it) => {
    const s = it.norm[c.spec!];
    if (!s) return UNKNOWN;
    let ok: boolean;
    if (c.op === "covers") {
      // "5 V" or "3.3 V" alone is a nominal rail, which says nothing about lower supplies.
      if (c.spec === "supply" && s.min === s.max && (s.max === 5 || s.max === 3.3) && v < s.max * 0.95) return { status: "unknown", actual: s.text };
      // A lone maximum ("18 V") is all some parts state; treat it as an upper limit.
      const lo = s.min === s.max ? -Infinity : s.min;
      ok = lo <= v + eps && s.max >= (v2 ?? v) - eps;
    } else if (c.op === "min") ok = s.max >= v - eps;
    else if (c.op === "max") ok = s.min <= v + eps;
    else ok = s.min <= (v2 ?? v) + eps && s.max >= v - eps;
    return { status: ok ? "pass" : "fail", actual: s.text };
  };
}

function textTester(c: Constraint): (it: Item) => Checked {
  if (c.field === "basic") return (it) => (it.tier === 2 ? { status: "pass", actual: "Basic part" } : { status: "fail", actual: "Extended part" });
  const re = new RegExp(c.pattern!, "i");
  if (c.field === "package") return (it) => (!it.pkg ? UNKNOWN : { status: re.test(it.pkg) ? "pass" : "fail", actual: it.pkg });
  if (c.field === "maker") return (it) => (!it.maker ? UNKNOWN : { status: re.test(it.maker) ? "pass" : "fail", actual: it.maker });
  const settles = c.attr ? new RegExp(c.attr, "i") : null;
  // Attribute objects are shared between parts, so each is only tested once.
  const seen = new Map<Attr, 0 | 1 | 2>();
  return (it) => {
    let other: string | null = null;
    for (const a of it.attrs) {
      let r = seen.get(a);
      if (r === undefined) seen.set(a, (r = re.test(`${a.name}: ${a.text}`) ? 1 : settles?.test(a.name) ? 2 : 0));
      if (r === 1) return { status: "pass", actual: a.text };
      if (r === 2) other ??= a.text;
    }
    if (re.test(it.description) || re.test(it.section.name) || re.test(it.mpn)) return { status: "pass", actual: c.display };
    return other !== null ? { status: "fail", actual: other } : UNKNOWN;
  };
}

/** Things a reviewer would raise even though the part passes. */
function cautions(q: ParsedQuery, it: Item, qty: number): string[] {
  const out: string[] = [];
  const specs = it.norm;
  const get = (k: string) => q.constraints.find((c) => c.spec === k && c.op !== "max")?.value;
  const vin = q.constraints.find((c) => c.spec === "vin");
  const vinTop = vin?.value2 ?? vin?.value;
  if (vinTop && specs.vin && specs.vin.max >= vinTop && specs.vin.max < vinTop * 1.2)
    out.push(`Only ${Math.round((specs.vin.max / vinTop - 1) * 100)}% input headroom; transients on a ${vinTop} V rail can exceed ${formatQty(specs.vin.max, "V")}.`);
  const io = get("iout") ?? get("irating");
  const cap = specs.iout ?? specs.irating;
  if (io && cap && cap.max >= io * 0.98 && cap.max < io * 1.15) out.push(`Rated right at your ${formatQty(io, "A")} load; check thermals.`);
  const vds = get("vds");
  if (vds && specs.vds && specs.vds.max >= vds * 0.98 && specs.vds.max < vds * 1.2) out.push(`Vds has little margin for switching spikes at ${vds} V.`);
  const vr = get("vrating");
  if (q.category === "capacitor" && vr && specs.vrating && specs.vrating.max < vr * 1.5 && !/C0G|NP0/i.test(`${it.description} ${it.attrs.map((a) => a.text).join(" ")}`))
    out.push("Class II ceramics lose capacitance near rated voltage; consider a higher rating.");
  if (it.stock > 0 && it.stock < Math.max(qty * 2, 100)) out.push(`Low stock (${it.stock}).`);
  return out;
}

export interface Scored<T> { item: T; fails: number; unknown: number; soft: number }

const DETAIL = 400;

/** Orders items by failed checks, then unstated ones, then how good a pick each is. */
export function score<T extends Item>(items: T[], q: ParsedQuery, qty: number): Scored<T>[] {
  const tests = q.constraints.map(tester);
  const upper = q.mpn?.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const list = items.map((item) => {
    let fails = 0, unknown = 0;
    for (const t of tests) { const s = t(item).status; if (s === "fail") fails++; else if (s === "unknown") unknown++; }
    const price = unitPrice(item, qty);
    if (q.in_stock && item.stock < qty) fails++;
    if (q.max_price !== null) { if (price === null) unknown++; else if (price > q.max_price) fails++; }
    return { item, fails, unknown, soft: 0, price };
  });

  // "Cheap" and "low" mean relative to the parts that fit, so rank within those.
  const fitting = list.filter((x) => !x.fails);
  const pool = fitting.length ? fitting : list;
  const percentile = (value: (x: (typeof list)[number]) => number | null, low: boolean) => {
    const sorted = pool.map(value).filter((v): v is number => v !== null).sort((a, b) => a - b);
    return (x: (typeof list)[number]): number | null => {
      const v = value(x);
      if (v === null || sorted.length < 2) return null;
      let lo = 0, hi = sorted.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
      const p = Math.min(1, lo / (sorted.length - 1));
      return low ? 1 - p : p;
    };
  };
  const cheap = percentile((x) => x.price, true);
  const cat = categoryById(q.category);
  const specValue = (k: string, dir: "low" | "high") => (x: (typeof list)[number]) => { const s = x.item.norm[k]; return s ? (dir === "low" ? s.min : s.max) : null; };
  const wishes = q.prefer.map((p) => ({ weight: p.spec === "price" ? 4 : 9, missing: -2, rank: p.spec === "price" ? cheap : percentile(specValue(p.spec, p.dir), p.dir === "low") }));
  if (!wishes.length && cat?.merit) wishes.push({ weight: 1, missing: 0, rank: percentile(specValue(...cat.merit), cat.merit[1] === "low") });
  const bounded = q.constraints.filter((c) => (c.op === "min" || c.op === "max") && c.spec && c.value! > 0);

  for (const x of list) {
    const { item } = x;
    let soft = 2.5 * Math.min(1, Math.log10(1 + item.stock) / 5) + 1.5 * (cheap(x) ?? 0) + (item.tier === 2 ? 1 : item.tier === 1 ? 0.4 : 0);
    if (item.stock < qty) soft -= 4;
    // Prefer the part sized for the job over one rated ten times higher.
    for (const c of bounded) {
      const s = item.norm[c.spec!];
      if (!s || s.max <= 0) continue;
      const over = c.op === "min" ? s.max / c.value! : 1;
      if (over > 2) soft -= Math.min(2, 0.7 * Math.log2(over / 2) + 0.2);
    }
    for (const w of wishes) { const p = w.rank(x); soft += p === null ? w.missing : w.weight * p; }
    if (cat?.columns.length) soft += cat.columns.filter((k) => item.norm[k]).length / cat.columns.length;
    if (upper) {
      const m = item.mpn.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (m === upper) soft += 100;
      else if (m.startsWith(upper)) soft += 20 - Math.min(5, (m.length - upper.length) * 0.4);
    }
    x.soft = soft;
  }
  const order = (a: Scored<T>, b: Scored<T>) => a.fails - b.fails || a.unknown - b.unknown || b.soft - a.soft;
  list.sort(order);
  // Cautions cost more to work out, so they only settle the leaders.
  const lead = list.slice(0, DETAIL);
  for (const x of lead) x.soft -= cautions(q, x.item, qty).length * 0.9;
  lead.sort(order);
  return [...lead, ...list.slice(DETAIL)];
}

export function explain(it: Item, q: ParsedQuery, qty: number): PartMatch {
  const checks: PartMatch["checks"] = q.constraints.map((c) => ({ id: c.id, label: c.label.trim(), want: c.display, ...tester(c)(it) }));
  const price = unitPrice(it, qty);
  if (q.in_stock) checks.push({ id: "stock", label: "Stock", want: "In stock", status: it.stock >= qty ? "pass" : "fail", actual: String(it.stock) });
  if (q.max_price !== null)
    checks.push({ id: "price", label: "Price", want: `≤ $${q.max_price}`, status: price !== null ? (price <= q.max_price ? "pass" : "fail") : "unknown", actual: price !== null ? `$${price}` : null });
  const fit = !checks.length ? "listed" : checks.some((c) => c.status === "fail") ? "fails" : checks.some((c) => c.status === "unknown") ? "check" : "meets";
  return { fit, checks, notes: cautions(q, it, qty) };
}

export function rank(results: ComponentResult[], q: ParsedQuery, qty: number): ComponentResult[] {
  return score(results.map((r) => Object.assign(toItem(r), { r })), q, qty).map(({ item }) => ({ ...item.r, match: explain(item, q, qty) }));
}

