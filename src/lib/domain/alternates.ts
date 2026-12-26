/** Drop-in candidates: same package, same values, ratings at least as good. */
import { categoryById, categoryForSection, SPEC_LABEL, SPECS } from "./categories";
import { search } from "./coordinator";
import type { ComponentResult } from "./models";
import type { Constraint, ConstraintOp, ParsedQuery } from "./query";
import { formatQty, formatRange } from "./units";

/** Specs where a swap must match in a different sense than a search would. */
const OPS: Record<string, ConstraintOp> = { standoff: "eq", fsw: "eq", itrip: "eq", vgsth: "max", hfe: "min", gain: "eq", bits: "min", sps: "min" };
/** Nice to know, but a different value rarely stops a swap. */
const SKIP = new Set(["iq", "noise", "psrr", "dropout", "ciss", "qg", "ft", "vos", "tcr", "esr", "ripple", "life", "ileak", "mcd", "tpd", "trr", "cj", "ipp", "ppp", "clamp", "angle", "fsw", "hfe", "vcesat", "ctr", "stability"]);
/** Text attributes that make two parts a different kind of thing. */
const KIND = /^(Type|Topology|Output Type|Output Configuration|Interface|Polarity|Connector Type|Gender|Logic Type|Temperature Coefficient|CPU Core|Illumination Color|Circuit|Channel Type|Reference Type|Driven Configuration|Diode Configuration|Number|Input Type)$/;

export const familyOf = (part: ComponentResult) => part.family ?? categoryForSection(part.category ?? "");

/** What another part must satisfy to stand in for this one. */
export function queryLike(part: ComponentResult, opts: { samePackage?: boolean } = {}): ParsedQuery | null {
  const cat = categoryById(familyOf(part));
  if (!cat || !part.norm) return null;
  const constraints: Constraint[] = [];
  for (const k of new Set([...cat.columns, ...Object.values(cat.bind)])) {
    const s = part.norm[k];
    if (!s || SKIP.has(k)) continue;
    const op = OPS[k] ?? SPECS[k].op;
    if (op === "eq" && s.min !== s.max) continue; // adjustable: no single value to match
    const c: Constraint = { id: `${k}:${op}`, label: SPEC_LABEL[k], op, spec: k, unit: s.unit, value: op === "min" ? s.max : op === "max" ? s.max * 1.25 : s.min, display: "" };
    if (op === "covers" && s.min !== s.max) c.value2 = s.max;
    c.display = (op === "min" ? "≥ " : op === "max" ? "≤ " : "") + (c.value2 ? formatRange(c.value!, c.value2, s.unit) : formatQty(c.value!, s.unit));
    constraints.push(c);
  }
  for (const [name, text] of Object.entries(part.specifications ?? {})) {
    if (!KIND.test(name)) continue;
    const e = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    constraints.push({ id: `${name}:text`, label: name === "Number" ? "Devices" : name, display: text, op: "text", pattern: `^${e(name)}: ${e(text)}`, attr: `^${e(name)}$` });
  }
  if (part.package && opts.samePackage !== false) {
    const name = part.package.replace(/\(.*$/, "").trim();
    constraints.push({ id: "package:text", label: "Package", display: name, op: "text", field: "package", pattern: `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` });
  }
  return {
    raw: `alternative to ${part.mpn}`, category: cat.id, category_label: cat.label, mpn: null, constraints, prefer: [],
    in_stock: true, max_price: null, qty: null, notes: [], leftover: [],
  };
}

export async function findAlternates(part: ComponentResult, qty = 1): Promise<ComponentResult[]> {
  const parsed = queryLike(part);
  if (!parsed) return [];
  const { results } = await search({ keyword: parsed.raw, in_stock_only: false, max_results: 12, parsed }, { qty, live: 0, facets: false });
  return results.filter((r) => r.mpn.toUpperCase() !== part.mpn.toUpperCase()).slice(0, 8)
    // Margin notes assume the limits are the design's; here they are the original part's ratings.
    .map((r) => ({ ...r, match: r.match && { ...r.match, notes: r.match.notes.filter((n) => n.startsWith("Low stock")) } }));
}
