/**
 * Copilot answers computed from the parts on screen, with no model
 * involved. Every sentence comes from the live data; if the data can't answer
 * the question, it says so.
 */
import { SPEC_LABEL, type SpecKey } from "./categories";
import type { ComponentResult } from "./models";
import { priceAt, totalStock } from "./rank";

const usd = (n: number) => `$${n < 0.1 ? +n.toPrecision(3) : n.toFixed(2)}`;
const spec = (p: ComponentResult, k: SpecKey) => p.norm?.[k];
const tag = (p: ComponentResult, k: SpecKey) => `${p.mpn} (${spec(p, k)!.text}${spec(p, k)!.inferred ? ", unconfirmed" : ""})`;

/** Question wording → the spec it is about, and which direction is better. */
const TOPICS: [RegExp, SpecKey[], "low" | "high"][] = [
  [/noise|quiet/i, ["noise"], "low"],
  [/offset|precis|accura/i, ["vos"], "low"],
  [/quiescent|\biq\b|standby|battery|low.?power|lower power/i, ["iq"], "low"],
  [/rds|on.?resist|conduction|coolest|thermal|heat|effici/i, ["rdson", "dcr", "vf"], "low"],
  [/gate charge|\bqg\b|switching loss/i, ["qg"], "low"],
  [/ripple|switching freq|smallest inductor|fsw/i, ["fsw"], "high"],
  [/current|amps?\b|load/i, ["iout", "id", "irating"], "high"],
  [/voltage|headroom|margin|transient/i, ["vin", "vds", "vrating", "standoff", "supply"], "high"],
  [/bandwidth|gbw|fast/i, ["gbw", "clock", "datarate"], "high"],
  [/flash|memory|storage/i, ["flash"], "high"],
  [/\bram\b/i, ["ram"], "high"],
  [/toleran/i, ["tolerance"], "low"],
];

export function analyse(question: string, parts: ComponentResult[], qty: number): string {
  if (!parts.length) return "There are no parts on screen to answer from.";
  const q = question.toLowerCase();
  const fits = parts.filter((p) => p.match?.fit !== "fails");
  const pool = fits.length ? fits : parts;
  const named = parts.filter((p) => q.includes(p.mpn.toLowerCase()));
  const priced = pool.flatMap((p) => { const at = priceAt(p.offers, qty); return at ? [{ p, at }] : []; }).sort((a, b) => a.at.unit - b.at.unit);

  if (named.length === 1 || parts.length === 1) return describe(named[0] ?? parts[0], qty);

  if (/cheap|price|cost|budget|afford/.test(q)) {
    if (!priced.length) return "None of these parts has a price listed.";
    const [a, b] = priced;
    const top = pool[0];
    const topPrice = priceAt(top.offers, qty);
    return `${a.p.mpn} is cheapest at ${a.at.offer.approx ? "about " : ""}${usd(a.at.unit)} each for ${qty}` + (a.at.order_qty > qty ? ` (minimum order ${a.at.order_qty})` : "") + "." +
      (b ? ` Next is ${b.p.mpn} at ${usd(b.at.unit)}.` : "") +
      (top.mpn !== a.p.mpn && topPrice ? ` The top-ranked ${top.mpn} is ${usd(topPrice.unit)}.` : "") +
      (a.p.match?.notes.length ? ` Watch out: ${a.p.match.notes[0]}` : "");
  }
  if (/stock|available|availability|lead/.test(q)) {
    const s = [...pool].sort((a, b) => totalStock(b.offers) - totalStock(a.offers));
    const out = pool.filter((p) => totalStock(p.offers) < qty).length;
    return `${s[0].mpn} has the most stock: ${totalStock(s[0].offers).toLocaleString("en-US")} units. ` + (out ? `${out} of ${pool.length} can't cover ${qty}.` : `All ${pool.length} can cover ${qty}.`);
  }
  for (const [re, keys, dir] of TOPICS) {
    if (!re.test(q)) continue;
    const key = keys.find((k) => pool.some((p) => spec(p, k)));
    if (!key) return `None of these listings states ${keys.map((k) => SPEC_LABEL[k]).join(" or ")}, so I can't rank on that. The datasheets will have it.`;
    const known = pool.filter((p) => spec(p, key)).sort((a, b) => (dir === "low" ? spec(a, key)!.min - spec(b, key)!.min : spec(b, key)!.max - spec(a, key)!.max));
    const rest = pool.length - known.length;
    return `On ${SPEC_LABEL[key]}, ${tag(known[0], key)} leads` + (known[1] ? `, then ${known.slice(1, 3).map((p) => tag(p, key)).join(" and ")}` : "") + "." + (rest ? ` ${rest} part${rest > 1 ? "s don't" : " doesn't"} state it.` : "");
  }
  if (/best|recommend|which|pick|choose|should|why|summar|differ/.test(q)) {
    const top = pool[0];
    const alt = priced.find((x) => x.p.mpn !== top.mpn);
    return `${describe(top, qty)}` + (alt ? ` The cheapest other option is ${alt.p.mpn} at ${usd(alt.at.unit)}.` : "");
  }
  return "I can answer that from the listings only for price, stock and the specs in the table. For anything open-ended, use Copy for Claude or ChatGPT, or connect one over MCP.";
}

function describe(p: ComponentResult, qty: number): string {
  const at = priceAt(p.offers, qty);
  const pass = p.match?.checks.filter((c) => c.status === "pass" && c.actual) ?? [];
  const open = p.match?.checks.filter((c) => c.status === "unknown") ?? [];
  const bad = p.match?.checks.filter((c) => c.status === "fail") ?? [];
  const facts = pass.length
    ? `meets ${pass.map((c) => (c.id === "stock" ? "stock" : `${c.label} (${c.actual})`)).join(", ")}`
    : Object.entries(p.norm ?? {}).slice(0, 4).map(([k, v]) => `${SPEC_LABEL[k]} ${v?.text}`).join(", ") || "has no parsed specs";
  return `${p.mpn} ${facts}.` +
    (bad.length ? ` It misses ${bad.map((c) => `${c.label} ${c.want}`).join(", ")}.` : "") +
    (open.length ? ` The listing doesn't state ${open.map((c) => c.label).join(", ")}; check the datasheet.` : "") +
    ` ${totalStock(p.offers).toLocaleString("en-US")} in stock` + (at ? `, ${usd(at.unit)} each for ${qty}` : "") + "." +
    (p.match?.notes.length ? ` ${p.match.notes.join(" ")}` : "");
}

