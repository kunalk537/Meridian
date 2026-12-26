/**
 * Turns whatever a distributor returns — labelled attributes, or just JLCPCB's
 * unlabelled description string — into comparable numbers.
 *
 * `inferred: true` marks values read out of an unlabelled description. The UI
 * shows that, because guessing which "5V" is which can be wrong.
 */
import { type CategoryId, categoryById, categoryForSection, SPEC_LABEL, specForAttr, type SpecKey } from "./categories";
import { formatRange, parseQuantity, type Quantity } from "./units";

export interface NormSpec {
  min: number;
  max: number;
  unit: string;
  text: string;
  cond?: string;
  inferred?: boolean;
}
export type NormSpecs = Partial<Record<SpecKey, NormSpec>>;

function put(out: NormSpecs, key: SpecKey, q: Quantity, inferred: boolean) {
  const prev = out[key];
  // "Voltage - Input (Min)" / "(Max)" arrive as two rows: widen into a range.
  if (prev && !inferred && prev.unit === q.unit && prev.min === prev.max && q.min === q.max) {
    const min = Math.min(prev.min, q.min);
    const max = Math.max(prev.max, q.max);
    out[key] = { min, max, unit: q.unit, text: formatRange(min, max, q.unit) };
    return;
  }
  if (prev) return;
  out[key] = {
    min: q.min, max: q.max, unit: q.unit, cond: q.cond,
    text: formatRange(q.min, q.max, q.unit) + (q.cond ? ` @ ${q.cond}` : ""),
    ...(inferred ? { inferred: true } : {}),
  };
}

function fromLabels(cat: CategoryId | null, specs: Record<string, string>, out: NormSpecs) {
  for (const [label, value] of Object.entries(specs)) {
    const q = parseQuantity(value.replace(/℃.*/, "").replace(/ to /gi, "~"));
    const key = q && specForAttr(label.trim(), q.unit, cat);
    if (q && key) put(out, key, q, false);
  }
}

/** Bare numeric columns from parametric endpoints. */
export function numericSpec(min: unknown, max: unknown, unit: string): NormSpec | null {
  const lo = typeof min === "number" ? min : typeof max === "number" ? max : null;
  const hi = typeof max === "number" ? max : lo;
  if (lo === null || hi === null) return null;
  return { min: lo, max: hi, unit, text: formatRange(lo, hi, unit) };
}

function fromDescription(cat: CategoryId, description: string, out: NormSpecs) {
  const qs = description
    .split(/\s+/)
    .map((t) => (/℃/.test(t) ? null : parseQuantity(t)))
    .filter((q): q is Quantity => q !== null);
  const plain = (u: string) => qs.filter((q) => q.unit === u && !q.cond && q.min >= 0);
  const ranges = (u: string) => plain(u).filter((q) => q.min !== q.max);
  const singles = (u: string) => plain(u).filter((q) => q.min === q.max).sort((a, b) => a.max - b.max);
  const set = (k: SpecKey, q?: Quantity) => q && put(out, k, q, true);
  const last = <T,>(a: T[]) => a[a.length - 1];
  const amps = singles("A");
  const loads = amps.filter((q) => q.max >= 0.05);
  const quiescent = amps.filter((q) => q.max < 0.02);

  switch (cat) {
    case "buck": case "boost": case "buckboost": {
      const r = ranges("V").sort((a, b) => b.max - a.max || b.min - a.min);
      if (cat === "boost") {
        set("vin", last(r));
        if (r.length > 1) set("vout", r[0]);
      } else {
        set("vin", r[0]);
        if (r.length > 1) set("vout", r[1]);
      }
      if (r.length < 2) set("vout", last(singles("V")));
      set("iout", last(loads));
      set("fsw", last(plain("Hz").filter((q) => q.max >= 2e4).sort((a, b) => a.max - b.max)));
      set("iq", quiescent[0]);
      break;
    }
    case "ldo": {
      const s = singles("V");
      const r = ranges("V");
      if (r.length) { set("vout", r[0]); set("vin", last(s)); }
      else if (s.length > 1) { set("vin", last(s)); set("vout", s[s.length - 2]); }
      else set("vout", s[0]);
      set("iout", last(loads));
      set("iq", quiescent[0]);
      break;
    }
    case "mosfet":
      set("vds", last(singles("V")));
      set("vgsth", singles("V").filter((q) => q.max < 6)[0]);
      set("id", last(amps));
      set("rdson", qs.find((q) => q.unit === "Ω"));
      break;
    case "opamp": case "csa":
      set(cat === "csa" ? "vcm" : "supply", ranges("V").sort((a, b) => b.max - a.max)[0]);
      set("gbw", last(plain("Hz")));
      set("noise", qs.find((q) => q.unit === "nV/√Hz"));
      set("gain", plain("V/V")[0]);
      set("vos", singles("V").filter((q) => q.max < 0.05)[0]);
      if (cat === "opamp") set("iq", last(amps.filter((q) => q.max >= 1e-7 && q.max < 0.02)));
      break;
    case "schottky":
      set("vrating", last(singles("V")));
      set("irating", amps.filter((q) => q.max >= 0.05)[0]);
      set("vf", qs.find((q) => q.unit === "V" && q.cond));
      break;
    case "inductor":
      set("inductance", plain("H")[0]);
      set("irating", amps[0]);
      set("dcr", singles("Ω")[0]);
      set("tolerance", qs.find((q) => q.unit === "%"));
      break;
    case "capacitor":
      set("capacitance", plain("F")[0]);
      set("vrating", last(singles("V")));
      set("tolerance", qs.find((q) => q.unit === "%"));
      break;
    case "resistor":
      set("resistance", plain("Ω")[0]);
      set("power", plain("W")[0]);
      set("vrating", last(singles("V")));
      set("tolerance", qs.find((q) => q.unit === "%"));
      break;
    case "bead":
      set("zfreq", qs.find((q) => q.unit === "Ω" && q.cond));
      set("irating", amps[0]);
      break;
    case "crystal":
      set("freq", plain("Hz")[0]);
      set("load", plain("F")[0]);
      break;
    case "tvs":
      set("standoff", singles("V")[0]);
      set("cj", plain("F")[0]);
      break;
    case "mcu": {
      const mem = plain("B").sort((a, b) => a.max - b.max);
      set("flash", last(mem));
      if (mem.length > 1) set("ram", mem[0]);
      set("clock", last(plain("Hz").sort((a, b) => a.max - b.max)));
      set("supply", ranges("V")[0]);
      break;
    }
    case "usbc":
      set("vrating", last(singles("V")));
      set("irating", last(amps));
      break;
    default:
      set("supply", ranges("V").sort((a, b) => b.max - a.max)[0]);
      set("iout", last(loads));
      set("iq", quiescent[0]);
      set("datarate", last(plain("bps")));
  }
}

export function normalizeSpecs(
  cat: CategoryId | null,
  specs: Record<string, string> | undefined,
  description: string | null | undefined,
  known: NormSpecs = {},
): NormSpecs {
  const out: NormSpecs = { ...known };
  if (specs) fromLabels(cat, specs, out);
  if (cat && description) fromDescription(cat, description, out);
  return out;
}

/** Best category for a part from its own text (used when no query is around). */
export function columnsFor(cat: CategoryId | null): SpecKey[] {
  return categoryById(cat)?.columns ?? [];
}

/** Every spec to show for a part: the supplier's own table, plus anything only the parser found. */
export function specTable(p: { category?: string | null; norm?: NormSpecs; specifications?: Record<string, string> }): { label: string; text: string; inferred?: boolean; key?: SpecKey }[] {
  const cat = categoryForSection(p.category ?? "");
  const rows: { label: string; text: string; inferred?: boolean; key?: SpecKey }[] = [];
  const seen = new Set<string>();
  for (const [label, text] of Object.entries(p.specifications ?? {})) {
    if (!text || text === "-") continue;
    const key = Object.keys(p.norm ?? {}).find((k) => specForAttr(label, p.norm![k]!.unit, cat) === k);
    if (key) seen.add(key);
    rows.push({ label, text, key });
  }
  const extra = Object.entries(p.norm ?? {}).filter(([k, v]) => v && !seen.has(k)).map(([k, v]) => ({ label: SPEC_LABEL[k] ?? k, text: v!.text, inferred: v!.inferred, key: k }));
  return [...extra.filter((e) => e.key !== "pins"), ...rows, ...extra.filter((e) => e.key === "pins")];
}
