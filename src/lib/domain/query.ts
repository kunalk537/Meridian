/**
 * Plain English → engineering constraints.
 *
 * Deterministic on purpose: the same sentence always gives the same search, it
 * costs nothing and it needs no API key. Numbers are matched to specs by the
 * words beside them ("Vds > 60V", "under 10mΩ"), then by what that unit means
 * for the part family. Words nothing recognises are reported, never dropped.
 */
import { CATEGORIES, type Category, type CategoryId, categoryById, SPEC_LABEL, SPECS, type SpecKey } from "./categories";
import { formatQty, formatRange } from "./units";

/**
 * covers: the part's range must include the value (24 V in on a 4.5–40 V part)
 * min / max: the part must be at least / at most the value
 * eq: the part must be this value (or lie between value and value2)
 * any: some attribute in this unit must include the value
 * text: the part must mention it
 */
export type ConstraintOp = "covers" | "min" | "max" | "eq" | "any" | "text";

export interface Constraint {
  id: string;
  label: string;
  display: string;
  op: ConstraintOp;
  spec?: SpecKey;
  value?: number;
  value2?: number;
  unit?: string;
  /** For op "text": case-insensitive regex source. */
  pattern?: string;
  /** Where to look for the text; default is the whole part. */
  field?: "package" | "maker" | "basic";
  /** Attribute that settles it: a part stating something else there fails. */
  attr?: string;
  /** The part must not match. */
  not?: boolean;
}

export interface Preference { spec: SpecKey | "price"; dir: "low" | "high"; label: string }

export interface ParsedQuery {
  raw: string;
  category: CategoryId | null;
  category_label: string | null;
  mpn: string | null;
  /** "alternative to X": find parts like this one instead. */
  like?: string;
  /** Leave this part number out (it is the one being replaced). */
  exclude?: string;
  /** Distributor term when no family fits. */
  phrase?: string;
  constraints: Constraint[];
  prefer: Preference[];
  in_stock: boolean;
  max_price: number | null;
  qty: number | null;
  /** Design reasoning the parser applied, shown to the user. */
  notes: string[];
  /** Words nothing understood. */
  leftover: string[];
}

/** What the parts catalogue can tell the parser about unfamiliar words. */
export interface Lexicon {
  knows(word: string): boolean;
  makersFor(phrase: string): string[];
}

/* ------------------------------------------------------------- quantities */

const NUM = "(?:\\d+\\s*\\/\\s*\\d+|\\d+(?:\\.\\d+)?|\\.\\d+)";
const UNIT =
  "(?:nv\\s*\\/\\s*(?:√|rt|sqrt\\(?)?\\s*hz\\)?|v\\s*\\/\\s*[uµ]s|[pnuµmkg]?(?:Ω|ohms?)|[kmg]?hz|[kmg]?bps|[kmg]bit\\/s|[kmg]?sps|[kmg]i?(?:bytes?|bits?|b)" +
  "|[uµnmk]?(?:volts?|v)(?:rms|dc|ac|in|out)?|[uµnmp]?(?:amps?|a)|[uµmk]?(?:watts?|w)|[pnuµm]?f(?:arads?)?|[pnuµm]h|[pnuµ]c|[pnuµm]s(?:ec)?|ppm|%|mm|nm|mils?|°\\s?c|deg(?:rees)?\\s?c|c|mcd|db)";
const END = "(?![a-z0-9µΩ])";
const GE = ">=|≥|>|at least|over|above|more than|greater than|higher than|minimum(?: of)?|min\\.?(?: of)?";
const LE = "<=|≤|<|at most|under|below|less than|lower than|no more than|maximum(?: of)?|max\\.?(?: of)?|up to";
const ABOUT = "~|≈|around|about|approx(?:imately)?\\.?|roughly";
const CMP = `(?:(${GE})|(${LE})|(${ABOUT})|exactly|=|±|\\+\\/?-)`;

interface Qty { value: number; value2?: number; unit: string; cmp: "ge" | "le" | "about" | ""; soft: boolean; sup?: "in" | "out"; used?: boolean }

const PFX: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, k: 1e3, g: 1e9 };

function number(s: string): number {
  const f = /^(\d+)\s*\/\s*(\d+)$/.exec(s.trim());
  return f ? +f[1] / +f[2] : parseFloat(s);
}

/** Scale and SI unit for a unit as typed. "MHz" and "mhz" are both mega; "MΩ" is not "mΩ". */
function unitOf(raw: string, bits: boolean): { scale: number; unit: string; sup?: "in" | "out" } | null {
  const t = raw.replace(/\s/g, "");
  const l = t.toLowerCase();
  if (/^nv\//.test(l)) return { scale: 1e-9, unit: "V/√Hz" };
  if (/^v\/[uµ]s/.test(l)) return { scale: 1e6, unit: "V/s" };
  if (l === "%" || l === "ppm") return { scale: 1, unit: l };
  if (l === "db") return { scale: 1, unit: "dB" };
  if (l === "mcd") return { scale: 1e-3, unit: "cd" };
  if (l === "mm") return { scale: 1e-3, unit: "m" };
  if (l === "nm") return { scale: 1e-9, unit: "m" };
  if (/^mils?$/.test(l)) return { scale: 2.54e-5, unit: "m" };
  if (/^(°|deg)|^c$/.test(l)) return { scale: 1, unit: "℃" };
  let m = /^([kmg]?)(hz|sps|bps|bit\/s)$/.exec(l);
  if (m) return { scale: m[1] === "m" ? 1e6 : PFX[m[1]] ?? 1, unit: /hz|sps/.test(m[2]) ? "Hz" : "bps" };
  m = /^([kmg])i?(b|bits?|bytes?)$/.exec(l);
  if (m) {
    const isBits = /^bit/.test(m[2]) || (m[2] === "b" && t.endsWith("b") && (bits || /^[MG]b$/.test(t)));
    return { scale: { k: 1024, m: 1048576, g: 1073741824 }[m[1]]! / (isBits ? 8 : 1), unit: "B" };
  }
  m = /^([pnuµmkg]?)(Ω|ohms?)$/i.exec(t);
  if (m) return { scale: m[1] === "M" ? 1e6 : PFX[m[1].toLowerCase()] ?? 1, unit: "Ω" };
  m = /^([pnuµmkg]?)(volts?|v|amps?|a|watts?|w|farads?|f|h|c|s(?:ec)?)(rms|dc|ac|in|out)?$/.exec(l);
  if (!m) return null;
  return { scale: PFX[m[1]] ?? 1, unit: m[2].startsWith("sec") ? "s" : m[2][0] === "s" ? "s" : m[2][0].toUpperCase(), sup: m[3] === "in" || m[3] === "out" ? m[3] : undefined };
}

/* -------------------------------------------------------------- vocabulary */

type Feature = [match: RegExp, label: string, display: string, pattern: string, attr?: string];
const FEATURES: Feature[] = [
  [/\bcan.?fd\b/i, "CAN FD", "Yes", "\\bCAN.?FD\\b|flexible data|[58]\\s?Mbps"],
  [/\bCAN\b|\bcan(?=\s*$|\s*[,;/+&]|[- ]?(?:bus|interface|controller|transceiver|port|peripheral|support|2\.0|and (?:usb|spi|i2c|uart|lin|ethernet)|usb|spi|i2c|uart|lin|ethernet)\b)|\b(?:\d ?x?|with|usb|spi|uart|i2c|lin|ethernet)[ ,/+&]+can\b(?! (?:be|take|handle|run|do|drive|work|supply|deliver|survive|withstand|operate)\b)/, "CAN", "Yes", "\\bCAN(FD)?\\b"],
  [/\busb(.?otg)?\b/i, "USB", "Yes", "\\bUSB\\b"],
  [/\bble\b|bluetooth/i, "Bluetooth", "Yes", "bluetooth|\\bBLE\\b"],
  [/\bi2c\b|\biic\b/i, "Interface", "I²C", "\\bI2C\\b|\\bIIC\\b", "^interface"],
  [/\bspi\b/i, "Interface ", "SPI", "\\bSPI\\b", "^interface"],
  [/\buart\b/i, "UART", "Yes", "\\bUART\\b"],
  [/\bethernet\b/i, "Ethernet", "Yes", "ethernet"],
  [/rail.?to.?rail|\brr(io|o)?\b/i, "Rail-to-rail", "Yes", "rail.to.rail|\\bRRI?O?\\b"],
  [/(?<!a)synchronous|\bsync\b/i, "Synchronous", "Yes", "synchronous rectif\\w*: yes", "^synchronous rectifier"],
  [/(?:arm )?cortex.?(m\d+\+?)|\b(m0\+|m[34]f?|m7|m33)\b(?= mcu| micro)/i, "Core", "", "", "^cpu core"],
  [/risc-?v/i, "Core", "RISC-V", "risc-?v", "^cpu core"],
  [/\bx7r\b/i, "Dielectric", "X7R", "X7R", "^temperature coeff"], [/\bx5r\b/i, "Dielectric", "X5R", "X5R", "^temperature coeff"],
  [/\bx7s\b/i, "Dielectric", "X7S", "X7S", "^temperature coeff"], [/\bx6s\b/i, "Dielectric", "X6S", "X6S", "^temperature coeff"],
  [/\by5v\b/i, "Dielectric", "Y5V", "Y5V", "^temperature coeff"], [/\b(c0g|np0|cog)\b/i, "Dielectric", "C0G", "C0G|NP0", "^temperature coeff"],
  [/\b(un)?shielded\b/i, "Shielding", "", "", "^(type|shield)"],
  [/automotive|aec.?q\d*|car grade/i, "Automotive", "AEC-Q", "AEC.?Q|automotive|vehicle"],
  [/open.?drain/i, "Output", "Open-drain", "open.?drain", "^output type"], [/open.?collector/i, "Output", "Open-collector", "open.?collector", "^output (type|mode)"],
  [/push.?pull/i, "Output", "Push-pull", "push.?pull", "^output (type|mode)"],
  [/\badjustable\b|\bvariable output/i, "Output", "Adjustable", "adjustable", "^output type"], [/\bfixed\b/i, "Output", "Fixed", "\\bfixed\\b", "^output type"],
  [/bi-?directional/i, "Direction", "Bidirectional", "bidirectional", "^(polarity|channel type)"], [/uni-?directional/i, "Direction", "Unidirectional", "unidirectional", "^(polarity|channel type)"],
  [/right.?angled?|\b90.?deg\w*/i, "Mounting", "Right angle", "right.?angle", "^mounting"], [/\bvertical\b/i, "Mounting", "Vertical", "vertical", "^mounting"],
  [/through.?hole|\btht\b|\bleaded\b|\baxial\b|\bradial\b/i, "Mounting", "Through hole", "through.?hole|\\bTHT\\b|\\bP?DIP\\b|TO-?(220|247|92|126)|DO-?\\d+|axial|leaded"],
  [/\bfemale\b|receptacle/i, "Gender", "Female", "\\bfemale\\b", "^gender"], [/\bmale\b/i, "Gender", "Male", "\\bmale\\b", "^gender"],
  [/\blatching\b|self.?lock/i, "Action", "Latching", "latch|self.?lock"],
  [/normally.?open/i, "Contacts", "Normally open", "\\bNO\\b|normally open", "^circuit"], [/normally.?closed/i, "Contacts", "Normally closed", "\\bNC\\b|normally closed", "^circuit"],
  [/\b(sp|dp|3p|4p)(st|dt)\b/i, "Contacts", "", "", "^(circuit|contact form)"],
  [/water.?proof|ip6[5-8]/i, "Sealing", "Waterproof", "IP6[5-8]|waterproof", "^ip rating|^level of protection"],
  [/zero.?drift|chopper/i, "Zero-drift", "Yes", "zero.?drift|chopper"],
  [/common.?cathode/i, "Arrangement", "Common cathode", "common.?cathode"], [/common.?anode/i, "Arrangement", "Common anode", "common.?anode"],
  [/(three|3).?phase/i, "Phases", "Three-phase", "(three|3).?phase|brushless|bldc|\\b(3|6)\\b half", "^driven configuration"],
  [/\b(?:6|six)[- ]?(?:axis|dof)\b/i, "Axes", "6 (accelerometer + gyroscope)", "accelerometer.*gyro|gyro.*accelerometer|(6|six).?axis"], [/\b(?:9|nine)[- ]?(?:axis|dof)\b/i, "Axes", "9", "magnetometer|(9|nine).?axis"], [/\b(?:3|three)[- ]?axis\b/i, "Axes", "3", "X, ?Y, ?Z|(3|three).?axis"],
  [/schmitt/i, "Input", "Schmitt trigger", "schmitt"], [/half.?bridge/i, "Configuration", "Half-bridge", "half.?bridge"],
  [/\bhalf.?duplex\b/i, "Duplex", "Half", "half.?duplex", "^communication"], [/\bfull.?duplex\b/i, "Duplex", "Full", "full.?duplex", "^communication"],
  [/active.?low\b/i, "Active level", "Low", "active low|low level", "active level|control input"], [/active.?high\b/i, "Active level", "High", "active high|high level", "active level|control input"],
];
const COLOURS = "red|green|blue|white|yellow|orange|amber|pink|purple|black|gr[ae]y|warm white|cool white";
const COLOURED = new Set(["led", "wtb", "header", "femaleheader", "tact", "slidesw", "irled"]);
const GATES = "nand|nor|and|or|xor|xnor|not";

const PKG = /\b(0[12]005|0201|0402|0603|0805|1206|1210|1808|1812|2010|2220|2512|2725|2728|(?:smd)?(?:1612|2016|2520|3225|5032|7050)(?:-\d+p)?|t?sot-?\d+(?:-\d+)?|sc-?70(?:-\d+)?|sc-?\d{2}|e?soic-?\d+|[hv]?s?sop-?\d+|so-?\d{1,2}|h?t?ssop-?\d+|msop-?\d+|[vwuhx]*qfn-?\d*|[vwuhx]*[sd]on-?\d+|[wux]*dfn-?\d*|[lt]qfp-?\d+|p?dip-?\d+|d2pak|dpak|powerpak\S*|to-?\d{2,3}[a-z]*(?:-\d+)?|[a-z]*bga-?\d*|wlcsp-?\d*|sma[bf]?|sm[bc]|sod-?\d+\w*|do-?\d+\w*|hc-?49\w*|melf|minimelf)\b/i;

const MPN = /^(?=.*[a-z])(?=(?:.*\d){2})[a-z0-9][a-z0-9.\-\/+#]{3,}$/i;
const NOT_MPN = new RegExp(`^(${NUM}${UNIT}(rms|dc|ac)?|\\d+(\\.\\d+)?[pnuµkmr]|x[567][rst]|c0g|np0|usb.*|type-?c.*|cortex.*|m\\d+\\+?|wi-?fi\\d?|802.*|i[2]?c|\\d+[kmrunp]\\d+f?|rs-?\\d{3}|rj-?\\d\\d|db-?\\d\\d|cr\\d{4}|ip\\d\\d|aec-?q\\d+|bt\\d.*|[a-z]*\\d*v?(to|-|~)\\d+v|\\d+[- ]?(pin|bit|ch|pos|way|cell|x\\d+|mhz|segment|phase|channel|contact)s?(mm)?|\\d+[-~]\\d+.*|\\d+x\\d+.*|[ap]?m?\\d+-\\d+v)$`, "i");

/** Needs people describe by purpose rather than by part name. */
const PURPOSES: [RegExp, CategoryId, string][] = [
  [/(how fast|rpm|speed|rotation|spin|revolution|wheel)/i, "hall", "Rotation is usually sensed with a magnet and a Hall-effect sensor, so this searches those."],
  [/(measure|sense|monitor|read).*(current|amps)/i, "csa", "Measuring current usually means a shunt resistor and a current-sense amplifier, so this searches the amplifiers."],
  [/(measure|sense|monitor|read).*(temperature|heat)|how (hot|cold)/i, "tempsensor", ""],
  [/(measure|read|convert|digiti[sz]e).*(analog|voltage)/i, "adc", "Reading an analogue voltage needs an ADC, so this searches those."],
  [/(protect|clamp).*(usb|esd|surge|spike|transient|static|line|input)/i, "tvs", "Protecting a line from spikes is a TVS diode's job, so this searches those."],
  [/(protect).*(reverse|polarity)/i, "mosfet", "Reverse-polarity protection is usually a P-channel MOSFET in the supply line, so this searches those."],
  [/(store|save|remember|keep).*(data|settings|config|values|power)/i, "eeprom", "Small settings that must survive power-off usually go in an EEPROM, so this searches those."],
  [/(keep|track|know).*(time|date)/i, "rtc", ""],
  [/(charge|charging).*(batter|cell|li-?ion|lipo|phone)/i, "charger", ""],
  [/(turn|switch).*(on|off|load|led strip|solenoid|relay|motor|pump|fan)|drive.*(solenoid|relay|load|led strip|pump|fan)/i, "mosfet", "Switching a load from a logic pin is usually an N-channel MOSFET, so this searches those."],
  [/(drive|spin|run|control).*(motor)/i, "motor", ""],
  [/(drive|power|run).*(speaker)|make.*(sound|noise|louder)/i, "audioamp", ""], [/\bbeep|alarm sound/i, "buzzer", ""],
  [/(connect|talk|convert).*(usb).*(uart|serial|micro)/i, "usbbridge", ""],
  [/(detect|sense).*(light|dark)/i, "light", ""], [/(detect|sense).*(motion|movement|tilt|shake|vibration)/i, "imu", ""],
  [/(detect|sense).*(magnet|door|lid)/i, "hall", ""], [/(detect|sense).*(humid|moist)/i, "humidity", ""],
  [/(filter|suppress).*(noise|emi)/i, "bead", "Supply noise at high frequency is usually filtered with a ferrite bead, so this searches those."],
  [/(isolate|isolation|galvanic)/i, "isolator", ""],
];

const MAKERS: Record<string, string> = {
  ti: "texas instruments", st: "stmicroelectronics", stm: "stmicroelectronics", adi: "analog devices", maxim: "(maxim|analog devices)", linear: "(linear|analog devices)", "on semi": "onsemi", on: "onsemi", ir: "infineon", atmel: "microchip", mps: "monolithic power", ad: "analog devices", aos: "alpha", wurth: "w[uü]rth", würth: "w[uü]rth", nordic: "nordic", epson: "(seiko )?epson", samsung: "samsung", panasonic: "panasonic", rohm: "rohm", diodes: "diodes inc", "diodes inc": "diodes inc",
};

const STOP = new Set(("take takes taking least most run runs running handle handles able drive drives drv thats a an the with and or for of in to on at by that this is are be it its need needs want wants i me my we find show get give look looking search some any part parts component components ic ics chip chips module device good best decent nice great small tiny smd smt surface mount from can has have having native support supports supporting output input power rated rating voltage current use used using like which when while my please something someone thing about around only also very really high low compatible suitable type series spec specs range value values digital analog circuit board pcb project design me option options available new cheap single version per line lines signal supply rail load channel channels pin pins driver under over than between up as if so do does not no without will would should could what where how out off cheapest best sized equivalent equivalents fet fets lipo li-ion lithium battery cell cells single from bus module modules around nominal typical standard normal regular common decent").split(" "));

const VOCAB = new Set(
  [...CATEGORIES.flatMap((c) => [c.label, ...c.phrases]), "schottky capacitor resistor inductor regulator transistor transceiver connector receptacle microcontroller thermistor thyristor varistor potentiometer optocoupler electrolytic tantalum ceramic crystal oscillator temperature accelerometer gyroscope amplifier comparator converter synchronous bidirectional automotive isolated precision momentary mosfet quiescent efficiency bluetooth ethernet multiplexer supervisor reference brushless stepper channel"]
    .join(" ").toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 4),
);

function edits(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j), prev2: number[] = [];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev2[j - 2] + 1);
    }
    prev2 = prev; prev = row;
  }
  return prev[b.length];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* ------------------------------------------------------------------ parser */

const CONVERTERS: Record<CategoryId, SpecKey> = { buck: "vin", boost: "vin", buckboost: "vin", ldo: "vin", isodcdc: "supply", dcmodule: "supply", chargepump: "supply" };
const BITS = new Set(["eeprom", "norflash", "nand", "fram", "sram", "dram"]);
const GRID = new Set(["header", "femaleheader", "idc", "wtb", "termblock", "b2b"]);

function findCategory(text: string): Category | null {
  // "TVS for a USB-C port" is a TVS: the words before "for" name the part.
  const head = text.split(/\b(?:for|with|that|which|using|to (?:drive|power|protect|control|measure|switch))\b/i)[0];
  return CATEGORIES.find((c) => c.match.test(head)) ?? CATEGORIES.find((c) => c.match.test(text)) ?? null;
}

export function parseQuery(raw: string, lex?: Lexicon): ParsedQuery {
  const q: ParsedQuery = {
    raw, category: null, category_label: null, mpn: null, constraints: [], prefer: [],
    in_stock: false, max_price: null, qty: null, notes: [], leftover: [],
  };
  let s = ` ${raw.normalize("NFC").replace(/[→⇒]|->|=>/g, " to ").replace(/[Ωω]/g, "Ω").replace(/μ/g, "µ").replace(/[–—−]/g, "-").replace(/℃/g, "°C").replace(/(\d),(\d{3})\b/g, "$1$2").replace(/[“”"]/g, " ")} `;

  // --- spelling -----------------------------------------------------------
  for (const w of new Set(s.toLowerCase().match(/[a-z]{5,}/g) ?? [])) {
    if (VOCAB.has(w) || VOCAB.has(w.replace(/e?s$/, "")) || STOP.has(w) || lex?.knows(w) || (!lex && w.length < 7)) continue;
    const near = [...VOCAB].map((v) => [edits(w, v), v] as const).filter(([d]) => d <= (w.length > 7 ? 2 : 1)).sort((a, b) => a[0] - b[0])[0];
    if (!near) continue;
    s = s.replace(new RegExp(`\\b${w}\\b`, "gi"), near[1]);
    q.notes.push(`Read “${w}” as “${near[1]}”.`);
  }

  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(s);
    if (m) s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`;
    return m;
  };
  const add = (c: Omit<Constraint, "id">) => {
    const id = c.spec ? `${c.spec}:${c.op}` : `${c.label.trim().toLowerCase()}:${c.op === "any" ? `any-${c.unit}` : c.display.toLowerCase()}${c.not ? ":not" : ""}`;
    if (!q.constraints.some((x) => x.id === id)) q.constraints.push({ id, ...c });
  };

  s = s.replace(/\b(?:single|one)[- ]cell\b/i, "1 cell").replace(/\b(?:two|dual)[- ]cell\b/i, "2 cell");

  // --- commercial ---------------------------------------------------------
  if (take(/\b(?:in[- ]?stock|available(?: now)?)\b/i)) q.in_stock = true;
  const price = take(/(?:under|below|less than|cheaper than|<=?|max(?:imum)?|up to)\s*\$\s*(\d*\.?\d+)(?:\s*(?:each|ea|\/pc|per (?:piece|unit)))?|\$\s*(\d*\.?\d+)\s*(?:max|or less|each)/i);
  if (price) q.max_price = parseFloat(price[1] ?? price[2]);
  const cents = take(/(?:under|below|less than|<=?)\s*(\d+)\s*(?:cents?|¢)/i);
  if (cents) q.max_price = +cents[1] / 100;
  const qty = take(/\b(?:for\s+)?(\d{1,6})(k?)\s*(?:pcs|pieces|boards|units|off)\b/i) ?? take(/\b(?:qty|quantity)\s*(?:of|:|=)?\s*(\d{1,6})(k?)\b/i);
  if (qty) q.qty = Math.max(1, parseInt(qty[1], 10) * (qty[2] ? 1000 : 1));
  if (take(/\b(?:jlc(?:pcb)?\s*)?basic(?:\s*parts?)?\b/i)) add({ label: "JLCPCB", display: "Basic part", op: "text", field: "basic" });

  // --- part numbers -------------------------------------------------------
  const like = take(/\b(?:alternatives?|replacements?|equivalents?|substitutes?|drop.?in|pin.?compatible|similar|same as|cross.?refer\w*|second source|instead of|cheaper than|better than)\b[^a-z0-9]*(?:parts?\s*)?(?:to|for|of|with|than|replacement for)?\s+(?:an?\s+|the\s+)?([a-z0-9][a-z0-9.\-\/+#]{3,})/i);
  if (like && /\d/.test(like[1])) {
    q.like = like[1];
    if (/cheaper/i.test(raw)) q.prefer.push({ spec: "price", dir: "low", label: "low price" });
  }
  const series = q.like ? null : take(/\b(?:sn|cd|mc)?(74[a-z]{1,4}|74)\b(?!\d)/i);
  if (series) add({ label: "Series", display: series[1].toUpperCase(), op: "text", pattern: `\\b[A-Z]{0,3}${series[1]}(?=\\d|\\b)` });
  if (!q.like) for (const w of s.split(/[\s,;()]+/)) {
    const t = w.replace(/[.]+$/, "");
    if (/^(esp32\S*|esp8266\S*|stm32\w*|rp20\d\d|c\d{4,9})$/i.test(t) || (MPN.test(t) && !NOT_MPN.test(t) && !(PKG.exec(t)?.[0].length === t.length))) {
      q.mpn = t; s = s.replace(w, " "); break;
    }
  }

  // --- family -------------------------------------------------------------
  let cat = q.like ? null : findCategory(s);
  // "1M 0805": a bare value and a chip size can only be a resistor.
  if (!cat && !q.mpn && !q.like && /(?:^|\s)\d+(?:\.\d+)?(?:[kKMRr]|[kKmMrR]\d+)\s/.test(s) && /\b(0201|0402|0603|0805|1206|1210|2010|2512)\b/.test(s)) cat = categoryById("resistor");
  let purpose = false;
  const vagueRegulator = !cat && /regulator|converter|\bpsu\b|power supply|step/i.test(s);
  const loose1 = cat && /\b(how|something|need to|want to|trying to)\b/i.test(s);
  if ((!cat || loose1) && !q.mpn && !vagueRegulator && !q.like) {
    const hit = PURPOSES.find(([re, id]) => re.test(s) && (!cat || cat.id === id));
    if (hit) { cat = categoryById(hit[1]); if (hit[2]) q.notes.push(hit[2]); s = s.replace(/(?<![\w.])[a-z][a-z'-]*/gi, (w) => (new RegExp(`^${UNIT}$`, "i").test(w) || PKG.test(w) || /^(low|high|under|over|at|least|most|below|above|to|between|and|max|min|dual|quad|single)$/i.test(w) || FEATURES.some(([re]) => re.test(w)) || lex?.makersFor(w.toLowerCase()).length ? w : " ")); purpose = true; }
  }

  // "TVS for a USB-C port": what it is for describes the design, not the part.
  if (cat && !purpose && cat.match.test(s.split(/\bfor\b/i)[0]))
    s = s.replace(/\bfor\s+(?:(?:an?|the|my|our)\s+)?((?:(?!(?:with|low|high|under|over|in|and|at|from|automotive|qty)\b)[a-z][\w-]*\s*){1,4})/i, (m, w) => (/automotive|aec/i.test(w) ? m : " "));

  // --- quantities → placeholders ------------------------------------------
  const found: Qty[] = [];
  const bitsFamily = BITS.has(cat?.id ?? "");
  if (cat && ["resistor", "shunt", "resnet", "pot", "digipot", "thermistor", "bead"].includes(cat.id)) {
    s = s.replace(/\b(\d+(?:\.\d+)?)\s*([kKMm]?)\s+ohms?\b/g, "$1$2Ω").replace(/\b(\d+)([kmr])(\d+)\b/gi, (_, a, p, b) => `${a}.${b}${/r/i.test(p) ? "" : p}Ω`) // 4k7, 2R2
      .replace(/\b(\d+(?:\.\d+)?)\s*([kKMRrm])\b(?!\s*Ω)/g, (_, a, p) => `${a}${/r/i.test(p) ? "" : p}Ω`); // 10k, 1M, 47R
  } else if (cat && /cap$|capacitor/.test(cat.id)) {
    s = s.replace(/\b(\d+)([pnuµ])(\d+)f?\b/gi, "$1.$3$2F").replace(/\b(\d+(?:\.\d+)?)\s*([pnuµ])\b/gi, "$1$2F");
  } else if (cat && ["crystal", "oscillator", "resonator"].includes(cat.id)) {
    s = s.replace(/\b(\d+(?:\.\d+)?)\s*([kM])\b(?!\s*Hz)/g, "$1$2Hz");
  } else if (cat?.id === "inductor") {
    s = s.replace(/\b(\d+)([nuµ])(\d+)h?\b/gi, "$1.$3$2H").replace(/\b(\d+)R(\d+)\b/g, "$1.$2µH").replace(/\b(\d+(?:\.\d+)?)\s*([nuµ])\b/gi, "$1$2H");
  }
  s = s.replace(/\b(\d+)v(\d)\b/gi, "$1.$2V"); // 3v3

  const place = (qt: Qty) => { found.push(qt); return ` §${found.length - 1}§ `; };
  const cmpOf = (ge?: string, le?: string, about?: string, tail?: string): Pick<Qty, "cmp" | "soft"> => {
    if (tail) return { cmp: /more|higher|better|greater|above|\+/.test(tail) ? "ge" : /less|lower|below|under|smaller/.test(tail) ? "le" : /min/i.test(tail) ? "ge" : "le", soft: /max|min/i.test(tail) };
    if (ge) return { cmp: "ge", soft: /^min/i.test(ge) };
    if (le) return { cmp: "le", soft: /^max|up to/i.test(le) };
    return { cmp: about ? "about" : "", soft: false };
  };
  const TAIL = "(?:\\s*(or (?:more|higher|better|greater|above|less|lower|below|under|smaller)|\\+(?![\\d/])|min(?:imum)?\\b\\.?|max(?:imum)?\\b\\.?))?";
  // Ranges and conversions: "4.5-40V", "between 3 and 5V", "24V to 5V".
  const conv = new RegExp(`(between\\s+|from\\s+)?(?<![\\w.§-])(-?${NUM})\\s*(${UNIT})?\\s*(-|~|to|\\.\\.+|and|in)\\s*(-?${NUM})\\s*(${UNIT})${END}(\\s*(?:in(?:put)?|vin|supply|wide)\\b)?`, "gi");
  let pair: { vin: number; vout: number } | null = null;
  s = s.replace(conv, (whole, lead, a, ua, sep, b, ub, tail) => {
    if (/^(and|in)$/i.test(sep) && !(lead || /^in$/i.test(sep))) return whole;
    const hi = unitOf(ub, bitsFamily);
    const lo = ua ? unitOf(ua, bitsFamily) : hi;
    if (!hi || !lo || lo.unit !== hi.unit) return whole;
    const v1 = number(a) * lo.scale, v2 = number(b) * hi.scale;
    const converts = hi.unit === "V" && !lead && !tail && /^(to|in)$/i.test(sep) && (!cat || cat.id in CONVERTERS) && !/logic|level/i.test(s);
    if (converts && !pair) { pair = { vin: v1, vout: v2 }; return " "; }
    if (/^in$/i.test(sep)) return whole;
    return place({ value: Math.min(v1, v2), value2: Math.max(v1, v2), unit: hi.unit, cmp: "", soft: false }) + (tail ?? "");
  });
  s = s.replace(new RegExp(`(?:${CMP}\\s*)?(?<![\\w.§])(-?${NUM})\\s*(${UNIT})${END}${TAIL}`, "gi"), (whole, ge, le, about, n, u, tail) => {
    // A bare "c" or "a" after a space is a word, not a unit.
    if (/^\d+(\.\d+)?\s+[ac]$/i.test(whole.trim())) return whole;
    const un = unitOf(u, bitsFamily);
    if (!un) return whole;
    return place({ value: number(n) * un.scale, unit: un.unit, sup: un.sup, ...cmpOf(ge, le, about, tail) });
  });

  // "24V to 5V regulator, 3A" doesn't say which topology; physics does.
  const amps = found.find((f) => f.unit === "A" && f.value >= 0.001)?.value;
  const inout = pair as { vin: number; vout: number } | null;
  if (!cat && !q.like && !q.mpn && (vagueRegulator || inout)) {
    const vs = found.filter((f) => f.unit === "V" && f.value2 === undefined);
    const vin = inout?.vin ?? (vs.length > 1 ? vs[0].value : undefined), vout = inout?.vout ?? (vs.length > 1 ? vs[1].value : undefined);
    let id: CategoryId;
    if (vin !== undefined && vout !== undefined) {
      const w = (vin - vout) * (amps ?? 0.1);
      id = vout > vin ? "boost" : w > 1 ? "buck" : "ldo";
      if (id === "buck") q.notes.push(`A linear regulator would burn ${+w.toFixed(1)} W dropping ${vin} V to ${vout} V at ${formatQty(amps ?? 0.1, "A")}, so this searches switching bucks.`);
      if (id === "ldo") q.notes.push(`Only ${+w.toFixed(2)} W to dissipate, so an LDO is the simpler choice.`);
    } else id = (amps ?? 0) > 1 ? "buck" : "ldo";
    cat = categoryById(id);
  }
  if (!cat && q.mpn) cat = /^esp/i.test(q.mpn) ? categoryById("wifi") : /^(stm32|rp2|atmega|attiny|pic1)/i.test(q.mpn) ? categoryById("mcu") : null;

  // --- specs by name, then by unit ----------------------------------------
  const inKey: SpecKey | undefined = cat ? CONVERTERS[cat.id] : undefined;
  const addSpec = (spec: SpecKey, f: Pick<Qty, "value" | "value2" | "unit" | "cmp" | "soft">) => {
    const d = SPECS[spec];
    let op: ConstraintOp = d.op;
    let { value, value2 } = f;
    if (value2 !== undefined) op = d.op === "covers" ? "covers" : "eq";
    else if (d.op === "covers") op = "covers";
    // "max 30A" on a rating still means "good for 30 A"; "under 30A" does not.
    else if (f.cmp === "ge" && !(f.soft && d.op === "max")) op = "min";
    else if (f.cmp === "le" && !(f.soft && d.op === "min")) op = "max";
    else if (f.cmp === "about") { op = "eq"; [value, value2] = [value * 0.8, value * 1.25]; }
    if (op === "min") value = Math.abs(value); // "-30V" on a P-channel part is a 30 V rating
    if (d.sym) { value = Math.abs(value); if (value2 !== undefined) { op = "max"; value = Math.max(value, Math.abs(value2)); value2 = undefined; } }
    const v = value2 === undefined ? formatQty(value, f.unit) : formatRange(value, value2, f.unit);
    add({ spec, op, value, value2, unit: f.unit, label: d.label, display: op === "min" ? `≥ ${v}` : op === "max" ? `≤ ${v}` : v });
  };
  const keys: SpecKey[] = cat ? [...new Set([...cat.columns, ...Object.values(cat.bind), ...Object.keys(SPECS)])] : Object.keys(SPECS);
  const own = new Set(cat ? [...cat.columns, ...Object.values(cat.bind)] : []);
  const named = (unit: string, text: string, side: "before" | "after"): { key: SpecKey; len: number } | null => {
    for (const k of keys) {
      const d = SPECS[k];
      if (d.unit !== unit || !d.alias) continue;
      if (k === "vin" && !own.has("vin")) continue;
      if (unit === "B" && bitsFamily && k !== "memory") continue;
      // Short aliases ("p", "z", "if") only count for families that use them.
      const m = side === "before"
        ? new RegExp(`(?:^|[\\s(,])(${d.alias})\\s*(?:of|is|=|:|rated|rating|up)?\\s*$`, "i").exec(text)
        : new RegExp(`^\\s*(${d.alias})(?![a-z0-9(])`, "i").exec(text);
      if (m && (m[1].length > 3 || own.has(k) || unit !== "")) return { key: k, len: m[0].length };
    }
    return null;
  };

  if (inout && cat) {
    addSpec(inKey ?? "supply", { value: inout.vin, unit: "V", cmp: "", soft: false });
    addSpec("vout", { value: inout.vout, unit: "V", cmp: "", soft: false });
  }
  for (let i = 0; i < found.length; i++) {
    const f = found[i];
    const mark = `§${i}§`;
    const at = s.indexOf(mark);
    if (at < 0) continue;
    const before = s.slice(0, at).trimEnd(), after = s.slice(at + mark.length).trimStart();
    let key: SpecKey | null = null;
    const b = named(f.unit, before, "before"), a = b ? null : named(f.unit, after, "after");
    if (f.sup) key = f.sup === "in" ? inKey ?? "supply" : "vout";
    else if (f.unit === "V" && !b && /^out\b/i.test(after)) key = "vout";
    else if (f.unit === "V" && !b && /^(in|bus|rail|system|battery)\b/i.test(after)) key = inKey ?? null;
    else if (b) { key = b.key; s = `${before.slice(0, before.length - b.len + (/^\s/.test(before.slice(-b.len)) ? 1 : 0))} ${s.slice(at)}`; }
    else if (a) { key = a.key; s = `${s.slice(0, at + mark.length)} ${after.slice(a.len)}`; }
    if (key) { addSpec(key, f); f.used = true; }
  }
  if (cat?.id === "csa") for (const f of found) if (!f.used && f.unit === "A") {
    f.used = true;
    q.notes.push(`The amplifier doesn’t set the current range; the shunt does. For ${formatQty(f.value, "A")}, ${formatQty(0.05 / f.value, "Ω")} gives 50 mV and burns ${formatQty(0.05 * f.value, "W")}.`);
  }
  // Tens of amps beside a gate driver is the motor's current, not the gate's.
  if (cat?.id === "gatedriver" || cat?.id === "isogate") for (const f of found) if (!f.used && f.unit === "A" && f.value >= 15) {
    f.used = true;
    q.notes.push(`The MOSFETs carry the ${formatQty(f.value, "A")}, not the gate driver, so it isn’t used as a limit here. Search for MOSFETs rated well above ${formatQty(f.value, "A")} to go with it.`);
  }
  // "Switch a 12 V motor from a 3.3 V pin": the pin drives the gate.
  if (purpose && cat?.id === "mosfet") {
    const vs = found.filter((f) => !f.used && f.unit === "V").sort((a, b) => a.value - b.value);
    if (vs.length > 1 && vs[0].value <= 5.5) {
      vs[0].used = true;
      addSpec("vgsth", { value: +(vs[0].value * 0.6).toFixed(1), unit: "V", cmp: "", soft: false });
      q.notes.push(`To turn on fully from ${formatQty(vs[0].value, "V")}, the gate threshold should be well below it. Check that Rds(on) is given at ${formatQty(vs[0].value, "V")} or less.`);
    }
    if (!/\bp[- ]?ch/i.test(raw)) add({ label: "Channel", display: "N-channel", op: "text", pattern: "\\bn-?channel", attr: "^(type|number)$" });
  }
  // Whatever wasn't named: a lone regulator voltage is its output; otherwise the family decides.
  const taken = (k: SpecKey) => q.constraints.some((c) => c.spec === k);
  const loose = found.filter((f) => !f.used);
  if (inKey) {
    const vs = loose.filter((f) => f.unit === "V");
    for (const f of vs.filter((v) => v.value2 !== undefined)) if (!taken(inKey)) { addSpec(inKey, f); f.used = true; }
    const singles = vs.filter((f) => !f.used).sort((a, b) => (cat!.id === "boost" ? a.value - b.value : b.value - a.value));
    if (singles.length > 1 && !taken(inKey) && !taken("vout")) { addSpec(inKey, singles[0]); addSpec("vout", singles[1]); singles[0].used = singles[1].used = true; }
    else for (const f of singles) { const k = !taken("vout") && !(f.value > 15 && !taken(inKey) && /^(buck|ldo)$/.test(cat!.id)) ? "vout" : !taken(inKey) ? inKey : null; if (k) { addSpec(k, f); f.used = true; } }
  }
  for (const f of loose) {
    if (f.used) continue;
    const bound = cat?.bind[f.unit];
    if (bound && !taken(bound)) addSpec(bound, f);
    else if (f.unit === "℃") addSpec("temp", f);
    else if (f.unit === "m" && cat && !own.has("pitch") && !own.has("wavelength")) add({ label: "Dimension", op: "any", value: f.value, unit: "m", display: formatQty(f.value, "m") });
    else {
      const v = f.value2 === undefined ? formatQty(f.value, f.unit) : formatRange(f.value, f.value2, f.unit);
      const label = { V: "Voltage", A: "Current", Ω: "Resistance", W: "Power", Hz: "Frequency", F: "Capacitance", H: "Inductance", s: "Time", B: "Memory", "%": "Tolerance", m: "Dimension" }[f.unit] ?? "Value";
      add({ label, op: "any", value: f.value, value2: f.value2, unit: f.unit, display: (f.cmp === "ge" ? "≥ " : f.cmp === "le" ? "≤ " : "") + v });
    }
  }
  if (q.category !== "ldo" && cat?.id === "ldo") {
    const vi = q.constraints.find((c) => c.spec === "vin")?.value, vo = q.constraints.find((c) => c.spec === "vout")?.value;
    const w = vi && vo && amps ? (vi - vo) * amps : 0;
    if (w > 1) q.notes.push(`This LDO would dissipate ${+w.toFixed(1)} W. Consider a buck converter.`);
  }
  s = s.replace(/§\d+§/g, " ");

  // --- counts ---------------------------------------------------------------
  const plain = (spec: SpecKey, value: number, cmp: Qty["cmp"] = "") => addSpec(spec, { value, unit: SPECS[spec].unit, cmp, soft: false });
  const grid = take(/\b(\d+)\s*x\s*(\d+)(?:\s*p(?:ins?)?)?\b(?!\s*(?:mm|x))/i);
  if (grid && cat && GRID.has(cat.id)) { plain("rows", Math.min(+grid[1], +grid[2])); plain("pins", +grid[1] * +grid[2]); }
  else if (grid) add({ label: "Size", display: `${grid[1]}×${grid[2]}`, op: "text", pattern: `${grid[1]}(\\.0)?\\s*(mm)?\\s*x\\s*${grid[2]}(\\.0)?` });
  const dims = take(/\b(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)(?:\s*x\s*\d+(?:\.\d+)?)?\s*mm\b/i);
  if (dims) add({ label: "Size", display: `${dims[1]} × ${dims[2]} mm`, op: "text", pattern: `${esc(dims[1])}(mm)?\\s*x\\s*${esc(dims[2])}` });
  const bits = take(/\b(\d+)[- ]?bits?\b/i);
  if (bits) cat && !BITS.has(cat.id) ? plain("bits", +bits[1]) : 0;
  if (cat && own.has("cells")) { const n = take(/\b(\d+)[- ]?(?:s|cells?)\b/i); if (n) plain("cells", +n[1]); }
  if (cat && own.has("gpio")) { const n = take(/\b(\d+)\+?\s*(?:gpios?|i\/?os?)\b/i); if (n) plain("gpio", +n[1]); }
  const ways = take(/\b(\d{1,3})[- ]?(?:pins?|pos(?:itions?)?|contacts?|ways?|p|circuits?|poles?)\b/i);
  if (ways) plain("pins", +ways[1]);
  const rows = take(/\b(single|dual|double|one|two)[- ]row\b/i);
  if (rows) plain("rows", /single|one/i.test(rows[1]) ? 1 : 2);
  if (cat && (own.has("channels") || ["mosfet", "bjt", "schottky", "zener", "diode", "opto", "shunt"].includes(cat.id))) {
    const n = take(/\b(\d{1,2})[- ]?(?:ch|channels?|:1|to-1)\b/i);
    const word = n ? null : take(/\b(single|dual|triple|quad|hex|octal)\b/i);
    const c = n ? +n[1] : word ? { single: 1, dual: 2, triple: 3, quad: 4, hex: 6, octal: 8 }[word[1].toLowerCase()]! : null;
    if (c !== null && own.has("channels")) plain("channels", c);
    else if (c === 2 && cat.id !== "opto") add({ label: "Count", display: "Dual", op: "text", pattern: "^(?!.*Number: 1 [NP]-channel).*(\\b2 (N|P|NPN|PNP)|N\\+P|dual|\\b2 pairs?|1 pair)|: 1 [NP]-channel transistor, 1 " , attr: "^number$" });
  }
  // "gain 50", "hfe > 200", "vin 24 vout 5"
  for (const k of cat ? own : []) {
    const d = SPECS[k];
    if (!d?.alias || taken(k)) continue;
    const m = take(new RegExp(`(?<=\\s)(?:${d.alias})\\s*(?:of|is|:)?\\s*${CMP}?\\s*(${NUM})\\s*(?=[\\s,;)]|x\\b)`, "i"));
    if (m) addSpec(k, { value: number(m[4]) * (d.unit === "m" ? 1e-3 : 1), unit: d.unit, ...cmpOf(m[1], m[2], m[3]) });
  }

  // --- words with a fixed meaning -------------------------------------------
  const pol = !cat || cat.id === "mosfet" || cat.id === "gan" || cat.id === "sicfet" ? take(/\b([np])[- ]?(?:ch(?:an(?:nel)?)?s?|fets?|mosfets?|mos)\b/i) : null;
  if (pol) add({ label: "Channel", display: `${pol[1].toUpperCase()}-channel`, op: "text", pattern: `\\b${pol[1]}-?channel`, attr: "^(type|number)$" });
  const npn = cat && ["bjt", "digitaltr", "opto"].includes(cat.id) ? take(/\b(npn|pnp|darlington)\b/i) : null;
  if (npn) add({ label: "Type", display: npn[1].toUpperCase(), op: "text", pattern: `\\b${npn[1]}\\b`, attr: "^type$" });
  if (cat?.id === "mosfet" && take(/logic.?level/i) && !taken("vgsth")) { addSpec("vgsth", { value: 2.5, unit: "V", cmp: "", soft: false }); q.notes.push("Logic-level: looking for a gate threshold of 2.5 V or less."); }
  if (cat?.id === "gate") { const g = take(new RegExp(`\\b(${GATES}|inverter|buffer)\\b`, "i")); if (g) add({ label: "Function", display: g[1].toUpperCase(), op: "text", pattern: /inverter|not/i.test(g[1]) ? "inverter|\\bnot gate" : `\\b${g[1]} gate`, attr: "^logic type" }); }
  if (cat && COLOURED.has(cat.id)) { const c = take(new RegExp(`\\b(${COLOURS})\\b`, "i")); if (c) add({ label: "Colour", display: c[1], op: "text", pattern: `colou?r: [^:]*${c[1].replace(/gr[ae]y/i, "gr[ae]y")}`, attr: "^illumination color|^color|cap color" }); }
  if (cat?.id === "usbc") {
    const t = take(/\b(?:usb[- ]?)?(?:type[- ]?c|usb[- ]?c|c)\b/i) ? "Type-C" : take(/\bmicro[- ]?(?:usb|b)?\b/i) ? "Micro" : take(/\bmini[- ]?(?:usb|b)?\b/i) ? "Mini" : take(/\btype[- ]?a\b|\busb[- ]?a\b/i) ? "Type-A" : take(/\btype[- ]?b\b/i) ? "Type-B" : null;
    if (t) add({ label: "Connector", display: t, op: "text", pattern: t.replace("-", "[- ]?"), attr: "^connector type" });
  }
  // Outside a known family a package name usually says what the thing is for ("TO-220 heatsink").
  const pkg = cat ? (["coax", "antenna"].includes(cat.id) ? null : take(PKG)) : /\bto-?\d/i.test(s) ? null : take(PKG);
  if (pkg) {
    const name = pkg[1].toUpperCase();
    const pat = name.replace(/^SO(IC|P)?-?(\d+)$/, "SO(IC|P)?-?$2").replace(/^(\D+?)-?(?=\d)/, (m) => (/^(SO\(|\d)/.test(name) || m.endsWith(")") ? m : `${m.replace(/-$/, "")}-?`)).replace(/(\d)-(\d)/, "$1-?$2");
    add({ label: "Package", display: name, op: "text", field: "package", pattern: `(^|[^A-Z0-9])[A-Z]{0,2}${pat}(?!\\d)` });
  }
  const without = /\b(?:without|no|not|non|excluding|except)[- ]+(?:an?\s+)?$/i;
  for (const [re, label, display, pattern, attr] of FEATURES) {
    const m = re.exec(s);
    if (!m) continue;
    if (cat && ((!attr && cat.match.test(m[0])) || (cat.id === "cmc" && /^(CAN|USB)/.test(label)) || (cat.id === "can" && /^CAN/.test(label) && label !== "CAN FD") || (cat.id === "usbc" && label === "USB") || (cat.id === "charger" && label === "USB"))) { take(cat.id === "charger" && label === "USB" ? re : /$^/); continue; }
    const not = without.test(s.slice(0, m.index));
    take(re);
    let c = { label: label.trim(), display, pattern };
    if (!pattern) {
      if (label === "Core") { const core = (m[1] ?? m[2]).toUpperCase(); c = { label, display: `Cortex-${core}`, pattern: `(cortex.|ARM.)${core.replace("+", "\\+")}(?![\\d])` }; }
      else if (label === "Shielding") c = { label, display: m[1] ? "Unshielded" : "Shielded", pattern: m[1] ? "unshielded|non-?shielded" : "(?<!un|non-|non)shielded|shielding: shield" };
      else c = { label, display: m[0].toUpperCase(), pattern: `\\b${m[0]}\\b` };
    }
    add({ ...c, op: "text", attr, ...(not ? { not: true, display: `Not ${c.display === "Yes" ? c.label : c.display}` } : {}) });
  }

  // --- preferences ------------------------------------------------------
  const prefer = (spec: SpecKey | "price", dir: "low" | "high", label: string) => { if (!q.prefer.some((p) => p.spec === spec)) q.prefer.push({ spec, dir, label }); };
  if (take(/\b(?:cheap(?:est|er)?|low(?:est)?[- ](?:cost|price)|inexpensive|budget)\b/i)) prefer("price", "low", "low price");
  for (const k of cat ? own : []) {
    const d = SPECS[k];
    if (!d?.alias) continue;
    const m = take(new RegExp(`\\b(ultra.?low|low(?:est)?|small(?:est)?|min(?:imum|imal)?|high(?:est)?|large(?:st)?|max(?:imum)?|best|good)[- ](?:${d.alias})(?![a-z])`, "i"));
    if (m) prefer(k, /low|small|min/i.test(m[1]) ? "low" : /high|large|max/i.test(m[1]) ? "high" : d.op === "max" ? "low" : "high", `${/low|small|min/i.test(m[1]) ? "low" : /high|large|max/i.test(m[1]) ? "high" : "good"} ${d.label}`);
  }
  for (const [re, k, label] of [[/\blow(?:est)?[- ]noise\b/i, "vnoise", "low noise"], [/\blow(?:est)?[- ]drop.?out\b/i, "dropout", "low dropout"], [/\blow(?:est)?[- ]leakage\b/i, "ileak", "low leakage"]] as [RegExp, SpecKey, string][])
    if (cat && !q.prefer.length && re.test(s)) { take(re); prefer(own.has("noise") && k === "vnoise" ? "noise" : k, "low", label); }
  if (take(/\b(?:ultra.?)?low(?:est)?[- ]power\b|micro.?power|nano.?power/i) && cat && own.has("iq")) prefer("iq", "low", "low quiescent current");
  if (take(/\bprecision\b|\bprecise\b|\baccurate\b/i) && cat) { const k = ["vos", "accuracy", "tolerance"].find((x) => own.has(x)); if (k) prefer(k, "low", "precision"); }
  if (take(/\b(?:fast(?:est)?|high[- ]speed)\b/i) && cat) { const k = ["tpd", "trr", "slew", "gbw", "sps", "datarate", "clock"].find((x) => own.has(x)); if (k) prefer(k, SPECS[k].op === "max" ? "low" : "high", "fast"); }
  if (take(/\bbright(?:est)?\b/i) && cat && own.has("mcd")) prefer("mcd", "high", "bright");
  if (take(/\befficient\b|high efficiency/i) && cat && own.has("rdson")) prefer("rdson", "low", "efficient");

  // --- makers and remaining words -------------------------------------------
  if (cat) s = s.replace(new RegExp(`(?:${cat.match.source})[a-z]*`, "gi"), (m) => (/(^|\s)\d/.test(m) || m.length > 60 || /\.\*/.test(cat!.match.source) ? m.split(/\s+/).filter((w) => !VOCAB.has(w.toLowerCase().replace(/s$/, ""))).join(" ") : " "));
  const words = s.split(/[\s,;()/:]+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+]+$/gu, "")).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i], l = w.toLowerCase();
    const maker = (p: string) => {
      const known = MAKERS[p];
      if (known && (p.length > 2 || p !== "on")) return known;
      const names = STOP.has(p) || VOCAB.has(p) || p.length < 3 ? [] : lex?.makersFor(p) ?? [];
      return names.length ? names.map(esc).join("|") : null;
    };
    const two = words[i + 1] ? `${l} ${words[i + 1].toLowerCase()}` : "";
    const m2 = two ? maker(two) : null, m1 = m2 ?? maker(l);
    if (m1 && !(q.mpn && l === q.mpn.toLowerCase())) {
      const not = /\b(not|no|non|without|except|excluding)(\s+(from|by|made by))?$/i.test(words.slice(0, i).join(" "));
      const shown = m2 ? `${w} ${words[i + 1]}` : w;
      add({ label: "Maker", display: `${not ? "Not " : ""}${l in MAKERS && w.length <= 3 ? w.toUpperCase() : shown}`, op: "text", field: "maker", pattern: `^(${m1})`, ...(not ? { not: true } : {}) });
      if (m2) i++;
      continue;
    }
    if (w.length < 2 || /^\d+$/.test(w) && w.length < 3 || STOP.has(l) || (cat && (VOCAB.has(l) || VOCAB.has(l.replace(/s$/, "")))) || (cat && (cat.match.test(w) || cat.label.toLowerCase().split(/\W+/).some((x) => x === l || `${x}s` === l)))) continue;
    q.leftover.push(w);
  }

  // Words the catalogue uses become things the part must mention; others are reported.
  if (cat && lex) {
    const rest: string[] = [];
    for (const w of q.leftover) {
      if (lex.knows(w)) add({ label: "Mentions", display: w, op: "text", pattern: `\\b${esc(w.replace(/(ies|es|s|ing|ed)$/i, ""))}` });
      else rest.push(w);
    }
    q.leftover = rest;
  }
  if (!cat && !q.mpn && !q.like) q.phrase = q.leftover.join(" ") || raw.trim();
  q.category = cat?.id ?? null;
  q.category_label = cat?.label ?? null;
  return q;
}

/** Keyword string for distributors that only take free text. */
export function distributorKeyword(q: ParsedQuery): string {
  if (q.mpn) return q.mpn;
  const cat = categoryById(q.category);
  if (!cat) return q.phrase ?? q.raw;
  const vals = q.constraints
    .filter((c) => c.op === "eq" || c.op === "min" || (c.op === "text" && /Package|Dielectric|Channel/.test(c.label)))
    .map((c) => (c.op === "text" ? c.display : formatQty(c.value!, c.unit!).replace(" ", "")));
  return [cat.phrases[0], ...vals].join(" ");
}

export const specLabel = (k: string) => SPEC_LABEL[k] ?? k;
