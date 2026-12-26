/** Engineering quantities: parsing "4.5V~17V", "100nF", "5Ω@10V" and printing them back. */

const PREFIX: Record<string, number> = {
  p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, "": 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9,
};

export interface Quantity {
  min: number;
  max: number;
  unit: string;
  /** Test condition after "@", e.g. "10V" in "5Ω@10V". */
  cond?: string;
  /** The text this came from. */
  text: string;
}

const NUM = "[-+±]?\\d+(?:\\.\\d+)?";
const UNIT = "V\\/√Hz|V\\/[uµμ]s|Mbps|Kbps|kbps|bps|Hz|Mbit|Kbit|Gbit|V\\/V|Ω|ohms?|ohm|mm|nm|V|A|F|H|W|B|C|s|%|ppm|dB|cd|℃|°C";
const ONE = new RegExp(`^(${NUM})\\s*([pnuµμmkKMG]?)(${UNIT})$`);

function one(s: string): { v: number; unit: string } | null {
  const m = ONE.exec(s.trim());
  if (!m) return null;
  let unit = m[3];
  let scale = PREFIX[m[2]] ?? 1;
  if (/^ohm/i.test(unit)) unit = "Ω";
  if (unit === "B" && /k/i.test(m[2])) scale = 1024;
  if (unit === "B" && m[2] === "M") scale = 1024 * 1024;
  if (unit === "Mbps") { unit = "bps"; scale = 1e6; }
  if (/^kbps$/i.test(unit)) { unit = "bps"; scale = 1e3; }
  if (/^V\/[uµμ]s$/.test(unit)) { unit = "V/s"; scale *= 1e6; }
  if (unit === "mm" || unit === "nm") { scale = unit === "mm" ? 1e-3 : 1e-9; unit = "m"; }
  if (unit === "°C") unit = "℃";
  return { v: parseFloat(m[1].replace(/[±+]/, "")) * scale, unit };
}

/** Parse one token (value or a~b range, optional @condition). */
export function parseQuantity(raw: string): Quantity | null {
  const text = raw.trim();
  const [body, ...rest] = text.replace(/\s+/g, "").split("@");
  const cond = rest.length ? rest.join("@").replace(/[()]/g, "") : undefined;
  // Several alternatives ("900mΩ@10V、1.1Ω@4.5V"): keep the first.
  const first = body.split(/[、,;]/)[0];
  const parts = first.split(/~|–/);
  if (parts.length === 2) {
    const b = one(parts[1]);
    if (!b) return null;
    // "3~5.5V" — the first half may omit its unit.
    const a = one(parts[0]) ?? (/^[-+]?\d+(\.\d+)?$/.test(parts[0]) ? { v: +parts[0], unit: b.unit } : null);
    if (!a || a.unit !== b.unit) return null;
    return { min: Math.min(a.v, b.v), max: Math.max(a.v, b.v), unit: b.unit, cond, text };
  }
  const v = one(first);
  return v ? { min: v.v, max: v.v, unit: v.unit, cond, text } : null;
}

const STEPS: [number, string][] = [
  [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"],
];
const SI = new Set(["V", "A", "Ω", "F", "H", "Hz", "W", "C", "s", "bps", "cd", "J", "V/√Hz", "V/℃", "T", "Pa"]);

export function formatQty(v: number, unit: string): string {
  const n = (x: number) => String(+x.toPrecision(unit === "Hz" ? 7 : 4));
  if (unit === "B") {
    if (v >= 1048576) return `${+(v / 1048576).toFixed(2)} MB`;
    return v >= 1024 ? `${+(v / 1024).toFixed(1)} KB` : `${v} B`;
  }
  if (unit === "V/s") return `${n(v / 1e6)} V/µs`;
  if (unit === "m") return Math.abs(v) < 2e-6 && v ? `${n(v * 1e9)} nm` : `${n(v * 1e3)} mm`;
  if (unit === "s" && v >= 31536000) return `${n(v / 31536000)} years`;
  if (unit === "s" && v >= 3600) return `${n(v / 3600)} h`;
  if (unit === "" && Math.abs(v) >= 10000) return Math.round(v).toLocaleString("en-US");
  if (!SI.has(unit)) return `${n(v)}${unit && ` ${unit}`}`;
  if (v === 0) return `0 ${unit}`;
  const a = Math.abs(v);
  const [s, p] = STEPS.find(([k]) => a >= k * 0.9999) ?? STEPS[STEPS.length - 1];
  return `${n(v / s)} ${p}${unit}`;
}

export function formatRange(min: number, max: number, unit: string): string {
  const [lo, hi] = [formatQty(min, unit), formatQty(max, unit)];
  if (min === max) return hi;
  const [n, u] = lo.split(" ");
  const sep = min < 0 ? " to " : "–";
  return (u ?? "") === (hi.split(" ")[1] ?? "") ? `${n}${sep}${hi}` : `${lo} – ${hi}`; // "4.5–40 V"
}
