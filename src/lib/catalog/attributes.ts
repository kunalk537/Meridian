/** Turns jlcparts' attribute table into readable text plus one comparable range each. */
import { formatQty, formatRange } from "../domain/units";

export type RawAttr = [name: string, def: { format: string; values: Record<string, [unknown, string]> }];

export interface Attr {
  name: string;
  text: string;
  /** Set for numeric attributes: SI base unit ("" for counts) and the headline range. */
  unit?: string;
  min?: number;
  max?: number;
}

const UNITS: Record<string, string> = {
  voltage: "V", current: "A", resistance: "Ω", capacitance: "F", inductance: "H", frequency: "Hz", power: "W",
  temperature: "℃", percentage: "%", charge: "C", time: "s", length: "m", data_size: "B", data_rate: "bps",
  count: "", ratio: "", lsb: "LSB", decibel: "dB", decibel_milliwatt: "dBm", slew_rate: "V/s",
  voltage_noise_density: "V/√Hz", ppm: "ppm", temperature_coefficient: "ppm", angle: "°", energy: "J", kelvin: "K",
  luminous_intensity: "cd", luminous_flux: "lm", area_mm2: "mm²", awg: "AWG", force: "N", magnetic_flux_density: "T",
  pressure: "Pa", voltage_temperature_drift: "V/℃", melting_i2t: "A²s", rotational_speed: "rpm",
};

const TRANSLATE: [RegExp, string][] = [
  [/,?卧贴/g, ",horizontal"], [/,?立贴/g, ",vertical"], [/\(交错脚\)/g, ",staggered pins"], [/螺栓安装/g, "bolt mount"], [/带/g, "with "],
  [/弯插/g, "THT right angle"], [/插件|直插/g, "THT"], [/贴片/g, "SMD"], [/高弯|弯/g, " right angle"], [/，/g, ","], [/、/g, ", "], [/[\u4e00-\u9fff]+/g, ""],
];
export const english = (s: string) => TRANSLATE.reduce((t, [re, to]) => t.replace(re, to), s);

const isNaNish = (v: unknown) => v === "NaN" || v === null || (typeof v === "number" && !Number.isFinite(v));

export function readAttribute([name, def]: RawAttr): Attr | null {
  const tokens = [...def.format.matchAll(/(@\s*|\/|x\s*)?\$\{([^}]+)\}/g)];
  if (!tokens.length) return null;
  const at = (key: string) => def.values[key] ?? [null, ""];
  const lead = at(tokens[0][2])[1];
  const unit = UNITS[lead] ?? lead.replace(/_/g, " ");

  const print = (key: string): string => {
    const [v, kind] = at(key);
    if (isNaNish(v)) return "\u0000";
    if (typeof v !== "number") return english(String(v));
    // Yes/no attributes are stored as a 0/1 count named after the attribute itself.
    if (kind === "count" && v <= 1 && key.toLowerCase() === name.toLowerCase()) return v ? "Yes" : "No";
    if (kind === "count" && !/^(count|resolution|number|channels?)\b/.test(key) && !/^(Number of|With )/.test(name)) return `${v} ${v === 1 ? key.replace(/s$/, "") : key}`.replace(/\b(npn|pnp)\b/, (t) => t.toUpperCase()).replace(/ ([np])-channel/, (_, t: string) => ` ${t.toUpperCase()}-channel`);
    if (kind === "count" && /\(Bit\)|\(Bits\)|^Core Size/.test(name)) return `${v}-bit`;
    return formatQty(v, UNITS[kind] ?? kind.replace(/_/g, " "));
  };

  // The headline values are those of the leading kind that aren't test conditions.
  const nums = tokens
    .filter((t) => !t[1] && !/^condition/.test(t[2]) && at(t[2])[1] === lead)
    .map((t) => at(t[2])[0])
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  let range: Pick<Attr, "unit" | "min" | "max"> = {};
  let symmetric = false;
  if (nums.length) {
    let min = Math.min(...nums), max = Math.max(...nums);
    symmetric = min === -max && max > 0 && nums.length === 2 && !/^operating/i.test(name);
    if (symmetric) min = max;
    range = { unit, min, max };
  }

  let text: string;
  if (symmetric) text = `±${formatQty(range.max!, unit)}`;
  else if (/^\$\{[^}]+\} ~ \$\{[^}]+\}$/.test(def.format) && nums.length === 2) text = formatRange(range.min!, range.max!, unit);
  else {
    text = def.format.replace(/\$\{([^}]+)\}/g, (_, k) => print(k))
      .replace(/\s*[@/,;x~]\s*\u0000/g, "").replace(/^\u0000\s*[@,;/~]?\s*/, "").replace(/\u0000/g, "").trim();
  }
  if (!text || /^[-–]$/.test(text)) return null;
  return { name: name.replace("Circluar", "Circular"), text, ...range };
}
