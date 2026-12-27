/** Part lookups in the shape a model reads. Shared by the MCP server and the search page's own AI. */
import { z } from "zod";
import { catalogReady } from "@/lib/catalog/sync";
import { findAlternates } from "@/lib/domain/alternates";
import { SPEC_LABEL } from "@/lib/domain/categories";
import { search } from "@/lib/domain/coordinator";
import { type ComponentResult, excludeNone } from "@/lib/domain/models";
import { getProvider } from "@/lib/domain/providers/registry";
import { priceAt, totalStock } from "@/lib/domain/rank";

export const searchInput = {
  request: z.string().min(1).max(2000).describe("The need in plain words, e.g. 'N-channel MOSFET 60V 30A low Rds(on)'"),
  quantity: z.number().int().min(1).default(1).describe("Quantity to price and check stock for"),
  providers: z.array(z.string()).nullish().describe("Limit to these sources; default is all configured"),
  manufacturer: z.string().nullish(),
  in_stock_only: z.boolean().default(false),
  max_results: z.number().int().min(1).max(50).default(10),
  filters: z.record(z.string(), z.array(z.string())).default({}).describe("Narrow by the keys returned in filter_by. Choices: {\"maker\": [\"Texas Instruments\"], \"attr:Type\": [\"N-Channel\"]}. Ranges take [low, high] with units, either may be empty: {\"spec:rdson\": [\"\", \"5m\"]}"),
  sort_by: z.string().nullish().describe("price, stock, or a spec key such as rdson"),
  sort_direction: z.enum(["asc", "desc"]).default("asc"),
};
export const partInput = { provider: z.string(), part_id: z.string() };
export const alternatesInput = { ...partInput, quantity: z.number().int().min(1).default(1) };

/** Compact row: enough to choose from without flooding the model's context. */
export function brief(p: ComponentResult, qty: number) {
  const at = priceAt(p.offers, qty);
  return excludeNone({
    mpn: p.mpn, manufacturer: p.manufacturer, description: p.description, package: p.package, fit: p.match?.fit,
    checks: p.match?.checks.map((c) => `${c.label} ${c.want}: ${c.status}${c.actual ? ` (${c.actual})` : ""}`), cautions: p.match?.notes,
    specs: Object.fromEntries(p.specifications && Object.keys(p.specifications).length > 2 ? Object.entries(p.specifications)
      : Object.entries(p.norm ?? {}).map(([k, v]) => [SPEC_LABEL[k] ?? k, v!.text + (v!.inferred ? " (inferred)" : "")])),
    stock: totalStock(p.offers), unit_price_usd: at?.unit, price_is_approximate: at?.offer.approx, min_order: at && at.order_qty > qty ? at.order_qty : undefined,
    jlcpcb_basic: p.basic || undefined, offers: p.offers.map((o) => ({ provider: o.provider, part_id: o.part_id })),
  });
}

const searchSchema = z.object(searchInput), partSchema = z.object(partInput), alternatesSchema = z.object(alternatesInput);

// An assistant takes the first answer as final, so give it the full library, not the stopgap used while it loads.
export async function searchParts(a: z.infer<typeof searchSchema>) {
  const full = await catalogReady();
  const r = await search({ keyword: a.request, manufacturer: a.manufacturer, in_stock_only: a.in_stock_only, max_results: a.max_results }, { providers: a.providers, qty: a.quantity, filters: a.filters, sort: a.sort_by ? { by: a.sort_by, dir: a.sort_direction } : null });
  return {
    understood_as: {
      category: r.query.category_label ?? undefined, part_number: r.query.mpn ?? undefined,
      constraints: r.query.constraints.map((c) => `${c.label} ${c.display}`), notes: r.query.notes, not_understood: r.query.leftover,
    },
    warning: full ? undefined : "The full parts library isn't available right now, so this is a partial search. Tell the user, and suggest trying again shortly.",
    matching_parts: r.total ?? undefined, confirmed_on_every_limit: r.confirmed ?? undefined,
    filter_by: r.facets.map((f) => f.kind === "choice" ? `${f.key}: ${f.options.slice(0, 8).map((o) => `${o.value} (${o.count})`).join(", ")}` : `${f.key}: ${f.low} to ${f.high}`),
    stock_as_of: r.catalog.as_of ?? undefined, sources: r.sources,
    parts: r.results.map((p) => brief(p, r.qty)),
  };
}
export async function partDetails(a: z.infer<typeof partSchema>) {
  await catalogReady();
  return excludeNone(await getProvider(a.provider).fetchDetails(a.part_id));
}
export async function substitutes(a: z.infer<typeof alternatesSchema>) {
  await catalogReady();
  const part = await getProvider(a.provider).fetchDetails(a.part_id);
  return { original: part.mpn, alternates: (await findAlternates(part, a.quantity)).map((p) => brief(p, a.quantity)) };
}

/** Runs one lookup for the search page. `step` is what the user sees. */
export async function runTool(name: string, args: unknown): Promise<{ result: unknown; step: string }> {
  if (name === "search_components") {
    const a = searchSchema.parse(args), result = await searchParts(a), n = result.matching_parts;
    return { result, step: `Searched “${a.request.slice(0, 200)}”${n !== undefined ? `: ${n.toLocaleString("en-US")} ${n === 1 ? "part" : "parts"}` : ""}` };
  }
  if (name === "get_component_details") {
    const result = await partDetails(partSchema.parse(args));
    return { result, step: `Checked ${result.mpn}` };
  }
  if (name === "find_alternates") {
    const result = await substitutes(alternatesSchema.parse(args));
    return { result, step: `Looked for substitutes for ${result.original}` };
  }
  throw new Error(`There is no tool called ${name}`);
}
