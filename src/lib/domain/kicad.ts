/**
 * CAD from KiCad's own official libraries (https://gitlab.com/kicad/libraries).
 *
 * Reads the libraries that ship with an installed copy of KiCad, so nothing is
 * scraped or converted. A part gets a symbol only when every symbol pin has a
 * pad on the footprint for that exact package; otherwise Meridian says what is
 * missing instead of guessing a pinout.
 *
 * The libraries are CC-BY-SA 4.0 with KiCad's design exception; see NOTICE.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { CATEGORIES, type CategoryId } from "./categories";
import type { ComponentResult } from "./models";

export const NOTICE =
  "Symbols and footprints: KiCad official libraries (https://gitlab.com/kicad/libraries), " +
  "CC-BY-SA 4.0 with an exception allowing use in any design. " +
  "Sourcing fields (LCSC, MPN, Manufacturer) added by Meridian.";

/* ----------------------------------------------------------- s-expressions */

interface Str { q: string }
type Node = string | Str | Node[];
const isStr = (n: Node | undefined): n is Str => typeof n === "object" && !Array.isArray(n);
const head = (n: Node) => (Array.isArray(n) && typeof n[0] === "string" ? n[0] : "");
const val = (n: Node | undefined): string => (n === undefined || Array.isArray(n) ? "" : isStr(n) ? n.q : n);
const kids = (n: Node, name: string) => (Array.isArray(n) ? (n.filter((c) => head(c) === name) as Node[][]) : []);
const kid = (n: Node, name: string): Node[] | undefined => kids(n, name)[0];
const nums = (n: Node[] | undefined) => (n ?? []).slice(1).map((x) => Number(val(x)));

function parse(src: string, start = 0): Node[] {
  const re = /\(|\)|"((?:[^"\\]|\\[\s\S])*)"|[^\s()"]+/g;
  re.lastIndex = start;
  const stack: Node[][] = [];
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[0] === "(") {
      const n: Node[] = [];
      stack[stack.length - 1]?.push(n);
      stack.push(n);
    } else if (m[0] === ")") {
      const n = stack.pop()!;
      if (!stack.length) return n;
    } else stack[stack.length - 1].push(m[1] !== undefined ? { q: m[1] } : m[0]);
  }
  throw new Error("Unbalanced KiCad file");
}

// Quoted strings keep their original escapes, so they are written back as-is.
const show = (n: Node, depth = 0): string => {
  if (!Array.isArray(n)) return isStr(n) ? `"${n.q}"` : n;
  if (n.every((c) => !Array.isArray(c))) return `(${n.map((c) => show(c)).join(" ")})`;
  const pad = "\n" + "\t".repeat(depth + 1);
  return "(" + n.map((c, i) => (Array.isArray(c) ? pad + show(c, depth + 1) : (i ? " " : "") + show(c))).join("") + "\n" + "\t".repeat(depth) + ")";
};
const quote = (s: string): Str => ({ q: s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\s+/g, " ") });

/* ---------------------------------------------------------- library index */

interface SymEntry { lib: string; name: string; at: number; footprint: string }
interface Index { root: string; symbols: SymEntry[]; footprints: string[] }

function kicadRoot(): string | null {
  const roots = [process.env.KICAD_LIBRARY_DIR];
  const win = [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs", "KiCad"), "C:/Program Files/KiCad"];
  for (const base of win) {
    if (!base || !existsSync(base)) continue;
    const versions = readdirSync(base).filter((v) => /^\d/.test(v)).sort((a, b) => parseFloat(b) - parseFloat(a));
    roots.push(...versions.map((v) => join(base, v, "share", "kicad")));
  }
  roots.push("/Applications/KiCad/KiCad.app/Contents/SharedSupport", "/usr/share/kicad", "/usr/local/share/kicad", join(homedir(), ".local/share/kicad"));
  return roots.find((r): r is string => Boolean(r && existsSync(join(r, "symbols")) && existsSync(join(r, "footprints")))) ?? null;
}

let indexing: Promise<Index | null> | null = null;

/** First use scans every symbol library (a few seconds); after that it's cached on disk. */
function library(): Promise<Index | null> {
  return (indexing ??= (async () => {
    const root = kicadRoot();
    if (!root) return null;
    const cacheFile = join(process.cwd(), ".meridian", "kicad-index.json");
    const stamp = `v1:${root}:${statSync(join(root, "symbols")).mtimeMs}`;
    try {
      const c = JSON.parse(await readFile(cacheFile, "utf8"));
      if (c.stamp === stamp) return c.index as Index;
    } catch {
      /* not built yet */
    }
    const symbols: SymEntry[] = [];
    for (const file of readdirSync(join(root, "symbols")).filter((f) => f.endsWith(".kicad_sym"))) {
      const src = await readFile(join(root, "symbols", file), "utf8");
      const tops = [...src.matchAll(/^(?:\t| {2})\(symbol "([^"]+)"/gm)];
      tops.forEach((m, i) => {
        const block = src.slice(m.index, tops[i + 1]?.index ?? src.length);
        const footprint = /\(property "Footprint" "([^"]*)"/.exec(block)?.[1] ?? "";
        symbols.push({ lib: file.slice(0, -10), name: m[1], at: m.index + m[0].indexOf("("), footprint });
      });
    }
    const footprints = readdirSync(join(root, "footprints"))
      .filter((d) => d.endsWith(".pretty"))
      .flatMap((d) => readdirSync(join(root, "footprints", d)).filter((f) => f.endsWith(".kicad_mod")).map((f) => `${d.slice(0, -7)}:${f.slice(0, -10)}`));
    const index = { root, symbols, footprints };
    await mkdir(join(process.cwd(), ".meridian"), { recursive: true })
      .then(() => writeFile(cacheFile, JSON.stringify({ stamp, index })))
      .catch(() => undefined); // read-only host: just rebuild next start
    return index;
  })());
}

const symPath = (ix: Index, lib: string) => join(ix.root, "symbols", `${lib}.kicad_sym`);

function loadSymbol(ix: Index, e: SymEntry): Node[] {
  const own = parse(readFileSync(symPath(ix, e.lib), "utf8"), e.at);
  const base = val(kid(own, "extends")?.[1]);
  if (!base) return own;
  // KiCad's "derived" symbols only override fields; flatten onto the parent.
  const parentEntry = ix.symbols.find((s) => s.lib === e.lib && s.name === base);
  if (!parentEntry) throw new Error(`Parent symbol ${base} not found`);
  const parent = loadSymbol(ix, parentEntry);
  const ownProps = new Map(kids(own, "property").map((p) => [val(p[1]), p]));
  const merged = parent.map((n) => (head(n) === "property" ? ownProps.get(val((n as Node[])[1])) ?? n : n));
  merged[1] = own[1];
  // Sub-units are named after their symbol; KiCad refuses the library otherwise.
  return merged.map((n) => (head(n) === "symbol" ? [(n as Node[])[0], { q: val((n as Node[])[1]).replace(base, val(own[1])) }, ...(n as Node[]).slice(2)] : n));
}

function loadFootprint(ix: Index, id: string): Node[] | null {
  const [lib, name] = id.split(":");
  const file = join(ix.root, "footprints", `${lib}.pretty`, `${name}.kicad_mod`);
  return existsSync(file) ? parse(readFileSync(file, "utf8")) : null;
}

const units = (sym: Node[]) => kids(sym, "symbol");
const pinsOf = (sym: Node[]) => units(sym).flatMap((u) => kids(u, "pin"));
const pinNumbers = (sym: Node[]) => new Set(pinsOf(sym).map((p) => val(kid(p, "number")?.[1])));
const padNumbers = (fp: Node[]) => new Set(kids(fp, "pad").map((p) => val(p[1])).filter(Boolean));

/* --------------------------------------------------------------- matching */

const CHIP: Record<string, string> = {
  "0201": "0201_0603Metric", "0402": "0402_1005Metric", "0603": "0603_1608Metric", "0805": "0805_2012Metric",
  "1206": "1206_3216Metric", "1210": "1210_3225Metric", "1812": "1812_4532Metric", "2010": "2010_5025Metric", "2512": "2512_6332Metric",
};
const CHIP_LIB: Partial<Record<CategoryId, [string, string]>> = {
  resistor: ["Resistor_SMD", "R"], capacitor: ["Capacitor_SMD", "C"], inductor: ["Inductor_SMD", "L"],
  bead: ["Inductor_SMD", "L"], led: ["LED_SMD", "LED"], schottky: ["Diode_SMD", "D"], tvs: ["Diode_SMD", "D"],
};
const NAMED: [RegExp, string][] = [
  [/^SOT-?23(-3L?)?$/, "Package_TO_SOT_SMD:SOT-23"],
  [/^T?SOT-?23-?5L?$/, "Package_TO_SOT_SMD:SOT-23-5"],
  [/^T?SOT-?23-?6L?$/, "Package_TO_SOT_SMD:SOT-23-6"],
  [/^SOT-?223(-[34]L?)?$/, "Package_TO_SOT_SMD:SOT-223-3_TabPin2"],
  [/^SOT-?89(-3L?)?$/, "Package_TO_SOT_SMD:SOT-89-3"],
  [/^(SOT-?323(-3)?|SC-?70(-3)?)$/, "Package_TO_SOT_SMD:SOT-323_SC-70"],
  [/^(SOT-?353|SC-?70-5)$/, "Package_TO_SOT_SMD:SOT-353_SC-70-5"],
  [/^(SOT-?363|SC-?70-6)$/, "Package_TO_SOT_SMD:SOT-363_SC-70-6"],
  [/^SOT-?563$/, "Package_TO_SOT_SMD:SOT-563"],
  [/^TO-?252(-[23]L?)?$/, "Package_TO_SOT_SMD:TO-252-2"],
  [/^TO-?263(-[23]L?)?$/, "Package_TO_SOT_SMD:TO-263-2"],
  [/^TO-?220(-3L?)?$/, "Package_TO_SOT_THT:TO-220-3_Vertical"],
  [/^TO-?92(-3L?)?$/, "Package_TO_SOT_THT:TO-92_Inline"],
  [/^(SMA|DO-214AC)$/, "Diode_SMD:D_SMA"], [/^(SMB|DO-214AA)$/, "Diode_SMD:D_SMB"], [/^(SMC|DO-214AB)$/, "Diode_SMD:D_SMC"],
  [/^SOD-?123$/, "Diode_SMD:D_SOD-123"], [/^SOD-?123FL?$/, "Diode_SMD:D_SOD-123F"], [/^SOD-?323$/, "Diode_SMD:D_SOD-323"], [/^SOD-?523$/, "Diode_SMD:D_SOD-523"],
  [/^(SOIC|SOP|SO)-?8$/, "Package_SO:SOIC-8_3.9x4.9mm_P1.27mm"],
  [/^(SOIC|SOP|SO)-?14$/, "Package_SO:SOIC-14_3.9x8.7mm_P1.27mm"],
  [/^(SOIC|SOP|SO)-?16$/, "Package_SO:SOIC-16_3.9x9.9mm_P1.27mm"],
  [/^V?MSOP-?8$/, "Package_SO:MSOP-8_3x3mm_P0.65mm"],
];
/** Leaded packages whose pin count and body fix the footprint. */
const FAMILY: Record<string, (n: string, body?: string) => RegExp> = {
  TSSOP: (n) => new RegExp(`^Package_SO:TSSOP-${n}_4\\.4x[\\d.]+mm_P0\\.65mm$`),
  LQFP: (n, b) => new RegExp(`^Package_QFP:LQFP-${n}_${b ?? "[\\dx.]+"}mm_P[\\d.]+mm$`),
  TQFP: (n, b) => new RegExp(`^Package_QFP:TQFP-${n}_${b ?? "[\\dx.]+"}mm_P[\\d.]+mm$`),
};

function footprintFor(ix: Index, cat: CategoryId | null, pkg: string | null | undefined): string | null {
  if (!pkg) return null;
  const have = (id: string) => (ix.footprints.includes(id) ? id : null);
  const size = /^(?:[RCL]|LED)?_?(\d{4})(?:_|$|\D)/i.exec(pkg)?.[1];
  const chip = cat && CHIP_LIB[cat];
  if (chip && size && CHIP[size]) return have(`${chip[0]}:${chip[1]}_${CHIP[size]}`);
  const can = /D(\d+(?:\.\d+)?)x?L(\d+(?:\.\d+)?)/i.exec(pkg);
  if (cat === "capacitor" && can) return have(`Capacitor_SMD:CP_Elec_${+can[1]}x${+can[2]}`);
  const body = /\((\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)\)/.exec(pkg);
  const name = pkg.replace(/\(.*$/, "").trim().toUpperCase();
  const fixed = NAMED.find(([re]) => re.test(name));
  if (fixed) return have(fixed[1]);
  const fam = /^(TSSOP|LQFP|TQFP)-?(\d+)$/.exec(name);
  if (fam) {
    const hits = ix.footprints.filter((f) => FAMILY[fam[1]](fam[2], body ? `${+body[1]}x${+body[2]}` : undefined).test(f));
    return hits.length === 1 ? hits[0] : null;
  }
  return null;
}

/** Exact name, KiCad's own `x` wildcards (STM32F405RGTx), or a base number plus ordering suffix. */
function symbolCandidates(ix: Index, mpn: string): SymEntry[] {
  const m = mpn.toUpperCase();
  const scored: { e: SymEntry; score: number }[] = [];
  for (const e of ix.symbols) {
    const n = e.name.toUpperCase();
    if (n === m) { scored.push({ e, score: 1000 }); continue; }
    if (n.length < 5 || n.slice(0, 3) !== m.slice(0, 3) || !/\d/.test(n)) continue;
    if (/x/.test(e.name)) {
      const body = e.name.split("x").map((s) => s.toUpperCase().replace(/[^A-Z0-9]/g, "\\$&")).join("[A-Z0-9]");
      if (new RegExp(`^${body}(TR)?$`).test(m)) scored.push({ e, score: 900 });
      continue;
    }
    const rest = m.slice(n.length);
    // TPS5420 must not match TPS54202: a digit after a digit is another part.
    if (m.startsWith(n) && rest.length <= 8 && !(/\d$/.test(n) && /^\d/.test(rest))) scored.push({ e, score: n.length });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.e);
}

const GENERIC: Partial<Record<CategoryId, string>> = {
  resistor: "R", capacitor: "C", inductor: "L", bead: "FerriteBead", led: "LED",
};

function genericSymbol(ix: Index, part: ComponentResult, cat: CategoryId | null, footprint: string): SymEntry | undefined {
  let name = cat ? GENERIC[cat] : undefined;
  if (footprint.includes("CP_Elec")) name = "C_Polarized";
  if (footprint.startsWith("Diode_SMD:")) {
    const d = part.description ?? "";
    // Arrays and bidirectional parts don't share the plain two-pin symbol.
    if (/array|common|bidirectional|bridge|dual/i.test(d)) return undefined;
    name = /schottky/i.test(`${d} ${part.category}`) ? "D_Schottky" : /zener/i.test(`${d} ${part.category}`) ? "D_Zener" : cat === "tvs" ? undefined : "D";
  }
  return name ? ix.symbols.find((s) => s.lib === "Device" && s.name === name) : undefined;
}

export interface CadMatch {
  available: boolean;
  /** KiCad library ids, e.g. "Regulator_Switching:TPS562200". */
  symbol: string | null;
  footprint: string | null;
  symbol_svg?: string;
  footprint_svg?: string;
  note: string;
}

export function categoryOf(part: ComponentResult): CategoryId | null {
  const text = `${part.category ?? ""} ${part.description ?? ""}`;
  if (/light emitting|\bLEDs?\b/.test(text) && !/driver/i.test(text)) return "led";
  const accepts = CATEGORIES.filter((c) => c.accept?.test(text));
  return (accepts.find((c) => c.match.test(text)) ?? accepts[0])?.id ?? null;
}

interface Resolved { symbol: Node[] | null; entry: SymEntry | null; footprint: Node[] | null; footprintId: string | null; note: string }

function resolve(ix: Index, part: ComponentResult): Resolved {
  const cat = categoryOf(part);
  let fpId = footprintFor(ix, cat, part.package);
  let fp = fpId ? loadFootprint(ix, fpId) : null;
  const pkgPins = /-(\d+)(?:\D|$)/.exec(part.package ?? "")?.[1];

  const tryEntry = (e: SymEntry): Resolved | null => {
    const sym = loadSymbol(ix, e);
    const pins = pinNumbers(sym);
    if (!pins.size) return null;
    let id = fpId, f = fp;
    if (!f && e.footprint) {
      // The symbol names its own footprint; accept it only if the pin count agrees.
      f = loadFootprint(ix, e.footprint);
      if (!f || !pkgPins || Math.abs(padNumbers(f).size - Number(pkgPins)) > 1) return null;
      id = e.footprint;
    }
    if (!f) return null;
    const pads = padNumbers(f);
    if (![...pins].every((p) => pads.has(p)) || pads.size - pins.size > 1) return null;
    return { symbol: sym, entry: e, footprint: f, footprintId: id, note: "Every symbol pin has a matching pad." };
  };

  const candidates = symbolCandidates(ix, part.mpn).slice(0, 6);
  for (const e of candidates) {
    const hit = tryEntry(e);
    if (!hit) continue;
    if (e.name.toUpperCase() !== part.mpn.toUpperCase()) hit.note += /x/.test(e.name)
      ? ` KiCad's ${e.name} covers this part's ordering variants.`
      : ` Matched on base number ${e.name}; check the pinout against the datasheet.`;
    return hit;
  }
  if (fpId) {
    const g = genericSymbol(ix, part, cat, fpId);
    const hit = g && tryEntry(g);
    if (hit) return hit;
  }
  if (!fp) fpId = null;
  return {
    symbol: null, entry: null, footprint: fp, footprintId: fpId,
    note: fp
      ? "KiCad has the footprint for this package but no symbol for this part number."
      : `KiCad's library has no symbol for this part number, and no single standard footprint for "${part.package ?? "unknown package"}".`,
  };
}

const NO_KICAD = "KiCad isn't installed on this machine. Install it, or point KICAD_LIBRARY_DIR at its share/kicad folder.";

export async function matchCad(part: ComponentResult): Promise<CadMatch> {
  const ix = await library();
  if (!ix) return { available: false, symbol: null, footprint: null, note: NO_KICAD };
  const r = resolve(ix, part);
  return {
    available: r.symbol !== null || r.footprint !== null,
    symbol: r.entry && `${r.entry.lib}:${r.entry.name}`,
    footprint: r.footprintId,
    ...(r.symbol ? { symbol_svg: symbolSvg(r.symbol) } : {}),
    ...(r.footprint ? { footprint_svg: footprintSvg(r.footprint) } : {}),
    note: r.note,
  };
}

/* ----------------------------------------------------------------- export */

function withFields(sym: Node[], name: string, part: ComponentResult, footprint: string): Node[] {
  const old = val(sym[1]);
  const lcsc = part.offers.find((o) => o.provider === "lcsc")?.part_id;
  const set: Record<string, string | null | undefined> = {
    Value: part.mpn, Footprint: footprint, Datasheet: part.datasheet_url, Description: part.description,
    LCSC: lcsc, MPN: part.mpn, Manufacturer: part.manufacturer,
  };
  const out = sym.map((n): Node => {
    if (head(n) === "symbol") {
      const u = n as Node[];
      return [u[0], quote(val(u[1]).replace(old, name)), ...u.slice(2)];
    }
    if (head(n) !== "property") return n;
    const p = n as Node[];
    const v = set[val(p[1])];
    delete set[val(p[1])];
    return v ? [p[0], p[1], quote(v), ...p.slice(3)] : p;
  });
  out[1] = quote(name);
  const at = out.findIndex((n) => head(n) === "symbol");
  const extra = Object.entries(set).filter(([, v]) => v).map(([k, v]): Node =>
    ["property", quote(k), quote(v!), ["at", "0", "0", "0"], ["hide", "yes"], ["effects", ["font", ["size", "1.27", "1.27"]]]]);
  out.splice(at < 0 ? out.length : at, 0, ...extra);
  return out;
}

/** One library holding every part KiCad can cover, plus copies of the footprints used. */
export async function kicadLibrary(parts: ComponentResult[]): Promise<{ files: Record<string, string>; included: string[]; missing: { mpn: string; reason: string }[] }> {
  const ix = await library();
  if (!ix) return { files: {}, included: [], missing: parts.map((p) => ({ mpn: p.mpn, reason: NO_KICAD })) };
  const symbols = new Map<string, Node[]>();
  const footprints = new Set<string>();
  const missing: { mpn: string; reason: string }[] = [];
  let version = "20251024";
  for (const part of parts) {
    const r = resolve(ix, part);
    if (r.footprintId) footprints.add(r.footprintId);
    if (!r.symbol || !r.footprintId || !r.entry) {
      missing.push({ mpn: part.mpn, reason: r.note });
      continue;
    }
    version = /\(version (\d+)\)/.exec(readFileSync(symPath(ix, r.entry.lib), "utf8").slice(0, 200))?.[1] ?? version;
    const name = part.mpn.replace(/[^\w.\-+]/g, "_");
    symbols.set(name, withFields(r.symbol, name, part, r.footprintId));
  }
  const files: Record<string, string> = {};
  if (symbols.size) {
    files["Meridian.kicad_sym"] = `(kicad_symbol_lib\n\t(version ${version})\n\t(generator "meridian")\n\t${[...symbols.values()].map((s) => show(s, 1)).join("\n\t")}\n)\n`;
  }
  for (const id of footprints) {
    const [lib, name] = id.split(":");
    files[`footprints/${lib}.pretty/${name}.kicad_mod`] = readFileSync(join(ix.root, "footprints", `${lib}.pretty`, `${name}.kicad_mod`), "utf8");
  }
  files["README.txt"] = [
    "Meridian parts for KiCad", "",
    "1. Preferences > Manage Symbol Libraries > Project Specific > add Meridian.kicad_sym",
    "2. Place parts as usual. Footprint, MPN, Manufacturer and LCSC fields are already filled in.",
    "3. Footprint fields point at KiCad's standard libraries, so nothing else needs installing.",
    "   Copies are in footprints/ in case your KiCad version lacks one.", "",
    ...(missing.length ? ["Not included:", ...missing.map((m) => `  ${m.mpn}: ${m.reason}`), ""] : []),
    NOTICE, "",
  ].join("\n");
  return { files, included: [...symbols.keys()], missing };
}

/* --------------------------------------------------------------- previews */

type P = [number, number];
const pt = (n: Node[] | undefined): P => nums(n).slice(0, 2) as P;
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const f = (n: number) => +n.toFixed(3);

class Canvas {
  out: string[] = [];
  lo: P = [Infinity, Infinity];
  hi: P = [-Infinity, -Infinity];
  see(...ps: P[]) {
    for (const [x, y] of ps) {
      this.lo = [Math.min(this.lo[0], x), Math.min(this.lo[1], y)];
      this.hi = [Math.max(this.hi[0], x), Math.max(this.hi[1], y)];
    }
  }
  svg(margin: number) {
    const [x, y] = this.lo;
    const w = this.hi[0] - x + 2 * margin, h = this.hi[1] - y + 2 * margin;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x - margin)} ${f(y - margin)} ${f(w)} ${f(h)}" width="100%" height="100%">${this.out.join("")}</svg>`;
  }
}

/** Shapes common to symbols (y up, flip = -1) and footprints (y down). */
function shape(c: Canvas, g: Node[], flip: 1 | -1, cls: string, minWidth: number) {
  const q = (p: P): P => [p[0], p[1] * flip];
  const width = Math.max(nums(kid(kid(g, "stroke") ?? [], "width"))[0] || nums(kid(g, "width"))[0] || 0, minWidth);
  const fill = /background|outline|solid|yes/.test(val(kid(kid(g, "fill") ?? [], "type")?.[1]) || val(kid(g, "fill")?.[1]));
  const attr = `class="${cls}${fill ? " f" : ""}" stroke-width="${f(width)}"`;
  switch (head(g).replace(/^(fp|gr)_/, "")) {
    case "rectangle": case "rect": {
      const a = q(pt(kid(g, "start"))), b = q(pt(kid(g, "end")));
      c.see(a, b);
      c.out.push(`<rect x="${f(Math.min(a[0], b[0]))}" y="${f(Math.min(a[1], b[1]))}" width="${f(Math.abs(a[0] - b[0]))}" height="${f(Math.abs(a[1] - b[1]))}" ${attr}/>`);
      break;
    }
    case "line": {
      const a = pt(kid(g, "start")), b = pt(kid(g, "end"));
      c.see(a, b);
      c.out.push(`<path d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}" ${attr}/>`);
      break;
    }
    case "polyline": case "poly": {
      const ps = kids(kid(g, "pts") ?? [], "xy").map((p) => q(pt(p)));
      if (!ps.length) break;
      c.see(...ps);
      c.out.push(`<path d="M${ps.map((p) => `${f(p[0])} ${f(p[1])}`).join("L")}${head(g).endsWith("poly") ? "Z" : ""}" ${attr}/>`);
      break;
    }
    case "circle": {
      const o = q(pt(kid(g, "center")));
      const end = kid(g, "end");
      const r = end ? Math.hypot(pt(end)[0] - o[0], pt(end)[1] - o[1]) : nums(kid(g, "radius"))[0];
      c.see([o[0] - r, o[1] - r], [o[0] + r, o[1] + r]);
      c.out.push(`<circle cx="${f(o[0])}" cy="${f(o[1])}" r="${f(r)}" ${attr}/>`);
      break;
    }
    case "arc": {
      const [a, m, b] = ["start", "mid", "end"].map((k) => q(pt(kid(g, k))));
      const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
      c.see(a, m, b);
      if (Math.abs(d) < 1e-9) break;
      const s = (p: P) => p[0] ** 2 + p[1] ** 2;
      const cx = (s(a) * (m[1] - b[1]) + s(m) * (b[1] - a[1]) + s(b) * (a[1] - m[1])) / d;
      const cy = (s(a) * (b[0] - m[0]) + s(m) * (a[0] - b[0]) + s(b) * (m[0] - a[0])) / d;
      const r = Math.hypot(a[0] - cx, a[1] - cy);
      const cross = (m[0] - a[0]) * (b[1] - a[1]) - (m[1] - a[1]) * (b[0] - a[0]);
      const side = (cx - a[0]) * (b[1] - a[1]) - (cy - a[1]) * (b[0] - a[0]);
      const large = cross * side > 0 ? 1 : 0;
      c.out.push(`<path d="M${f(a[0])} ${f(a[1])}A${f(r)} ${f(r)} 0 ${large} ${cross > 0 ? 0 : 1} ${f(b[0])} ${f(b[1])}" ${attr}/>`);
      break;
    }
  }
}

function symbolSvg(sym: Node[]): string {
  const c = new Canvas();
  const hideNames = val(kid(kid(sym, "pin_names") ?? [], "hide")?.[1]) === "yes";
  const hideNums = val(kid(kid(sym, "pin_numbers") ?? [], "hide")?.[1]) === "yes";
  // Units of a multi-part symbol are drawn side by side; unit 0 is shared.
  const byUnit = new Map<number, Node[][]>();
  for (const u of units(sym)) {
    const [, n, style] = /_(\d+)_(\d+)$/.exec(val(u[1])) ?? [];
    if (Number(style) > 1) continue; // alternate (De Morgan) body
    byUnit.set(Number(n), [...(byUnit.get(Number(n)) ?? []), u]);
  }
  const shared = byUnit.get(0) ?? [];
  const list = [...byUnit.keys()].filter((n) => n > 0);
  let shift = 0;
  for (const n of list.length ? list : [0]) {
    const u = new Canvas();
    const pinText: string[] = [];
    for (const body of n === 0 ? shared : [...shared, ...byUnit.get(n)!]) {
      for (const g of body.slice(2) as Node[][]) if (head(g) !== "pin") shape(u, g, -1, "body", 0.2);
      for (const p of kids(body, "pin")) {
        if (val(kid(p, "hide")?.[1]) === "yes") continue;
        const [x, y0, rot = 0] = nums(kid(p, "at"));
        const y = -y0, len = nums(kid(p, "length"))[0];
        const dx = Math.round(Math.cos((rot * Math.PI) / 180)), dy = -Math.round(Math.sin((rot * Math.PI) / 180));
        const e: P = [x + dx * len, y + dy * len];
        u.see([x, y], e);
        u.out.push(`<path d="M${f(x)} ${f(y)}L${f(e[0])} ${f(e[1])}" class="pin" stroke-width="0.15"/><circle cx="${f(x)}" cy="${f(y)}" r="0.25" class="end"/>`);
        const turn = dy ? ` transform="rotate(-90 ${f(e[0])} ${f(e[1])})"` : "";
        const forward = dx > 0 || dy < 0;
        const name = val(kid(p, "name")?.[1]).replace(/~\{([^}]*)\}/g, "$1");
        if (!hideNames && name && name !== "~")
          pinText.push(`<text x="${f(e[0] + (forward ? 0.5 : -0.5))}" y="${f(e[1] + 0.4)}" text-anchor="${forward ? "start" : "end"}" class="name"${turn}>${xml(name)}</text>`);
        if (!hideNums)
          pinText.push(`<text x="${f(e[0] + (forward ? -0.4 : 0.4))}" y="${f(e[1] - 0.25)}" text-anchor="${forward ? "end" : "start"}" class="num"${turn}>${xml(val(kid(p, "number")?.[1]))}</text>`);
      }
    }
    if (!Number.isFinite(u.lo[0])) continue;
    const off = shift - u.lo[0];
    c.see([u.lo[0] + off, u.lo[1]], [u.hi[0] + off, u.hi[1]]);
    c.out.push(`<g transform="translate(${f(off)} 0)">${u.out.join("")}${pinText.join("")}</g>`);
    shift += u.hi[0] - u.lo[0] + 5;
  }
  return c.svg(2);
}

function footprintSvg(fp: Node[]): string {
  const c = new Canvas();
  const layer = (g: Node[]) => val(kid(g, "layer")?.[1]);
  const late: string[] = [];
  for (const g of fp.slice(2) as Node[][]) {
    if (!/^fp_(line|rect|circle|arc|poly)$/.test(head(g))) continue;
    const l = layer(g);
    if (l === "F.SilkS" || l === "F.Fab" || l === "F.CrtYd") shape(c, g, 1, l === "F.SilkS" ? "silk" : l === "F.Fab" ? "fab" : "crtyd", 0.04);
  }
  for (const p of kids(fp, "pad")) {
    const [x, y, rot = 0] = nums(kid(p, "at"));
    const [w, h] = nums(kid(p, "size"));
    const layers = (kid(p, "layers") ?? []).slice(1).map(val).join(" ");
    if (!/Cu/.test(layers) && val(p[1]) === "") continue; // paste apertures
    const r = val(p[3]) === "rect" ? 0 : val(p[3]) === "roundrect" ? (nums(kid(p, "roundrect_rratio"))[0] ?? 0.25) * Math.min(w, h) : val(p[3]) === "custom" ? 0 : Math.min(w, h) / 2;
    const reach = Math.max(w, h) / 2;
    c.see([x - reach, y - reach], [x + reach, y + reach]);
    c.out.push(`<rect x="${f(x - w / 2)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" rx="${f(r)}" class="pad"${rot ? ` transform="rotate(${-rot} ${f(x)} ${f(y)})"` : ""}/>`);
    const d = kid(p, "drill");
    const dn = nums(d).filter((n) => !Number.isNaN(n));
    if (dn.length) c.out.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(dn[0] / 2)}" ry="${f((dn[1] ?? dn[0]) / 2)}" class="hole"/>`);
    const num = val(p[1]);
    if (num && Math.min(w, h) > 0.15) late.push(`<text x="${f(x)}" y="${f(y)}" font-size="${f(Math.min(Math.min(w, h) * 0.75, Math.max(w, h) / Math.max(num.length, 1), 1.2))}" class="padnum">${xml(num)}</text>`);
  }
  c.out.push(...late);
  return c.svg(0.6);
}
