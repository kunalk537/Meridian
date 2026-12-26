/** CSV in and out. No server dependencies, so the browser can use it too. */
import type { NewBomLine } from "@/lib/data/bom";
import type { BomLine } from "@/lib/data/types";
import type { BomMatch } from "./bom";

export interface BomRow { ref: string; qty: number; value: string; footprint: string; mpn: string; lcsc: string }

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.slice(0, src.search(/\r?\n|$/));
  const sep = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { rows[rows.length - 1].push(cell); cell = ""; }
    else if (c === "\n") { rows[rows.length - 1].push(cell); cell = ""; rows.push([]); }
    else if (c !== "\r") cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows.filter((r) => r.some((v) => v.trim()));
}

const HEADERS: Record<keyof BomRow, RegExp> = {
  ref: /^(ref(erence)?s?( ?des(ignators?)?)?|designators?|refdes)$/i,
  qty: /^(qty|quantity|qty per board|count|quantity per pcb)$/i,
  value: /^(value|val|comment)$/i,
  footprint: /^(footprint|package|case)$/i,
  mpn: /^(mpn|mfr\.? ?part ?(#|no\.?|number)?|manufacturer.?part.?(#|no\.?|number)?|part ?number|mfg.?p\/?n|manufacturer_part_number)$/i,
  lcsc: /^(lcsc.*|jlc.*part.*|supplier ?part.*)$/i,
};

/** KiCad, JLCPCB and spreadsheet exports; one row per reference is merged by value. */
export function readBom(text: string): { rows: BomRow[]; skipped: number; error?: string } {
  const table = parseCsv(text);
  const at = table.findIndex((r) => r.some((c) => HEADERS.ref.test(c.trim())) || r.some((c) => HEADERS.mpn.test(c.trim())));
  if (at < 0) return { rows: [], skipped: 0, error: "No header row found. It needs a Reference/Designator or MPN column." };
  const cols = Object.fromEntries(
    Object.entries(HEADERS).map(([k, re]) => [k, table[at].findIndex((c) => re.test(c.trim()))]),
  ) as Record<keyof BomRow, number>;
  const dnp = table[at].findIndex((c) => /^(dnp|do not populate)$/i.test(c.trim()));
  const cell = (r: string[], k: keyof BomRow) => (cols[k] < 0 ? "" : (r[cols[k]] ?? "").trim());
  const merged = new Map<string, BomRow>();
  let skipped = 0;
  for (const r of table.slice(at + 1)) {
    const ref = cell(r, "ref");
    const row: BomRow = {
      ref, value: cell(r, "value"), footprint: cell(r, "footprint"), mpn: cell(r, "mpn"), lcsc: cell(r, "lcsc").toUpperCase(),
      qty: parseInt(cell(r, "qty"), 10) || ref.split(/[\s,]+/).filter(Boolean).length || 1,
    };
    const mechanical = /^(TP|MH|H|FID|JP|NT|LOGO|#)/i.test(ref) || /testpoint|mountinghole|fiducial/i.test(`${row.value} ${row.footprint}`);
    if ((dnp >= 0 && /^(1|x|yes|true|dnp)$/i.test((r[dnp] ?? "").trim())) || mechanical || !(row.value || row.mpn || row.lcsc)) { skipped++; continue; }
    const key = [row.value, row.footprint, row.mpn, row.lcsc, /^[A-Z]+/i.exec(ref)?.[0]].join("|");
    const prev = merged.get(key);
    if (prev) { prev.ref += `, ${ref}`; prev.qty += row.qty; }
    else merged.set(key, row);
  }
  return { rows: [...merged.values()], skipped };
}

// A leading = + - @ would run as a formula when the file is opened in Excel.
const safe = (v: unknown) => {
  const s = String(v ?? "");
  const guarded = /^[=+\-@\t]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
};
const table = (rows: unknown[][]) => rows.map((r) => r.map(safe).join(",")).join("\r\n") + "\r\n";

export interface LineData { manufacturer?: string | null; package?: string | null; value?: string; footprint?: string; reason?: string; basic?: boolean; datasheet_url?: string | null }
export const lineData = (l: BomLine): LineData => (l.data as LineData | null) ?? {};

/** The four columns JLCPCB's assembly upload expects. */
export function jlcBom(lines: BomLine[]): string {
  return table([
    ["Comment", "Designator", "Footprint", "LCSC Part #"],
    ...lines.map((l) => [lineData(l).value || l.mpn, (l.ref ?? "").replace(/[\s,]+/g, ","), lineData(l).footprint || lineData(l).package || "", l.provider === "lcsc" ? l.part_id : ""]),
  ]);
}

export function fullBom(lines: BomLine[], build: number, quotes: Map<string, { unit: number | null; order_qty: number | null; total: number | null; stock: number | null }>): string {
  return table([
    ["Reference", "Qty per board", "Qty needed", "MPN", "Manufacturer", "Description", "Package", "Supplier", "Supplier part", "Unit price USD", "Order qty", "Line total USD", "Stock"],
    ...lines.map((l) => {
      const q = quotes.get(l.id);
      const d = lineData(l);
      return [l.ref, l.qty_per_board, l.qty_per_board * build, l.mpn, d.manufacturer, l.description, d.package, l.provider, l.part_id, q?.unit, q?.order_qty, q?.total?.toFixed(2), q?.stock];
    }),
  ]);
}

const SOURCING = { exact: "matched", suggested: "suggested", none: "unmatched" } as const;

export function toBomLine({ row, part, status, reason }: BomMatch): NewBomLine {
  return {
    ref: row.ref || null,
    qty_per_board: row.qty,
    mpn: part?.mpn ?? (row.mpn || row.value || row.lcsc),
    provider: part?.offers[0]?.provider ?? null,
    part_id: part?.offers[0]?.part_id ?? null,
    description: part?.description ?? null,
    sourcing: SOURCING[status],
    data: { value: row.value, footprint: row.footprint, reason, manufacturer: part?.manufacturer, package: part?.package, basic: part?.basic, datasheet_url: part?.datasheet_url },
  };
}
