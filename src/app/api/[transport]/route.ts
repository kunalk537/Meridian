import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { allProviders, getProvider, ProviderError } from "@/lib/domain/providers/registry";
import { search, history } from "@/lib/domain/coordinator";
import { findAlternates } from "@/lib/domain/alternates";
import { matchBom, quoteLines } from "@/lib/domain/bom";
import { fullBom, jlcBom, readBom, toBomLine } from "@/lib/domain/bom-csv";
import { type ComponentResult, excludeNone } from "@/lib/domain/models";
import { SPEC_LABEL } from "@/lib/domain/categories";
import { priceAt, totalStock } from "@/lib/domain/rank";
import type { NewBomLine } from "@/lib/data/bom";
import type { BomLine } from "@/lib/data/types";
import { addLines, createProject, getBom, listProjects, removeLine, updateLine } from "@/lib/local/workspace";
import { isLocalMode, LOCAL_USER, readLocal } from "@/lib/local/store";
import { baseUrl } from "@/lib/domain/config";
import { createAdminClient, isServiceRoleConfigured } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/domain/oauth";

export const runtime = "nodejs";
export const maxDuration = 120;

const INSTRUCTIONS =
  "Meridian: live electronic component search plus the user's saved projects and BOMs. " +
  "You do the engineering judgement; Meridian supplies live facts. Turn a vague need into a part type and " +
  "the limits the user stated ('hall effect sensor', '24V to 5V regulator, 3A'), then call search_components. " +
  "Parts come back ranked by fit with the checks behind it: 'pass', 'fail', or 'unknown' when the listing " +
  "doesn't state the spec. Specs marked inferred came from an unlabelled description; confirm those in the " +
  "datasheet before recommending a part. Quote part numbers and prices from tool results, never from memory. " +
  "Use find_alternates for substitutes, check_bom for a pasted CSV, and the project tools to save work the " +
  "user can open in Meridian. Changes to projects are visible to the user immediately.";

function textContent(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function err(message: string) {
  return { error: message };
}

/** Compact row: enough to choose from without flooding the model's context. */
function brief(p: ComponentResult, qty: number) {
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

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "list_providers",
      {
        title: "List Providers",
        description:
          "List all component data providers, their capabilities (search, pricing, " +
          "availability, datasheet, details), and whether each is configured. " +
          "Unconfigured providers include a hint about which environment variable enables them.",
        inputSchema: {},
      },
      async () =>
        textContent({
          providers: Array.from(allProviders().values()).map((p) => ({
            name: p.name,
            display_name: p.displayName,
            capabilities: Array.from(p.capabilities).sort(),
            configured: p.isConfigured(),
            ...(p.missingConfig() ? { how_to_enable: p.missingConfig() } : {}),
          })),
        }),
    );

    server.registerTool(
      "search_components",
      {
        title: "Search Components",
        description:
          "Find parts from a plain-English need, a part number (whole, partial or misspelt), spec limits by name " +
          "('Vds > 60V', 'Iq < 1uA'), or 'alternative to <part>'. Searches every part JLCPCB/LCSC stocks. Returns the " +
          "interpreted constraints, then parts ranked by fit with per-constraint checks, stock " +
          "and the unit price at the requested quantity.",
        inputSchema: {
          request: z.string().min(1).describe("The need in plain words, e.g. 'N-channel MOSFET 60V 30A low Rds(on)'"),
          quantity: z.number().int().min(1).default(1).describe("Quantity to price and check stock for"),
          providers: z.array(z.string()).nullish().describe("Limit to these sources; default is all configured"),
          manufacturer: z.string().nullish(),
          in_stock_only: z.boolean().default(false),
          max_results: z.number().int().min(1).max(50).default(10),
          filters: z.record(z.string(), z.array(z.string())).default({}).describe("Narrow by the keys returned in filter_by. Choices: {\"maker\": [\"Texas Instruments\"], \"attr:Type\": [\"N-Channel\"]}. Ranges take [low, high] with units, either may be empty: {\"spec:rdson\": [\"\", \"5m\"]}"),
          sort_by: z.string().nullish().describe("price, stock, or a spec key such as rdson"),
          sort_direction: z.enum(["asc", "desc"]).default("asc"),
        },
      },
      async ({ request, quantity, providers, manufacturer, in_stock_only, max_results, filters, sort_by, sort_direction }) => {
        try {
          const r = await search({ keyword: request, manufacturer, in_stock_only, max_results }, { providers, qty: quantity, filters, sort: sort_by ? { by: sort_by, dir: sort_direction } : null });
          return textContent({
            understood_as: {
              category: r.query.category_label ?? undefined, part_number: r.query.mpn ?? undefined,
              constraints: r.query.constraints.map((c) => `${c.label} ${c.display}`), notes: r.query.notes, not_understood: r.query.leftover,
            },
            matching_parts: r.total ?? undefined, confirmed_on_every_limit: r.confirmed ?? undefined,
            filter_by: r.facets.map((f) => f.kind === "choice" ? `${f.key}: ${f.options.slice(0, 8).map((o) => `${o.value} (${o.count})`).join(", ")}` : `${f.key}: ${f.low} to ${f.high}`),
            stock_as_of: r.catalog.as_of ?? undefined, sources: r.sources,
            parts: r.results.map((p) => brief(p, r.qty)),
          });
        } catch (e) {
          if (e instanceof ProviderError) return textContent(err(e.message));
          throw e;
        }
      },
    );

    server.registerTool(
      "find_alternates",
      {
        title: "Find Alternates",
        description: "Find in-stock substitutes: same package and value, ratings at least as good. Failed checks show how each differs.",
        inputSchema: { provider: z.string(), part_id: z.string(), quantity: z.number().int().min(1).default(1) },
      },
      async ({ provider, part_id, quantity }) => {
        try {
          const part = await getProvider(provider).fetchDetails(part_id);
          return textContent({ original: part.mpn, alternates: (await findAlternates(part, quantity)).map((p) => brief(p, quantity)) });
        } catch (e) {
          if (e instanceof ProviderError) return textContent(err(e.message));
          throw e;
        }
      },
    );

    server.registerTool(
      "check_bom",
      {
        title: "Check BOM",
        description:
          "Match a BOM CSV (KiCad, JLCPCB or spreadsheet export) to live parts and price it for a build. " +
          "'suggested' matches were chosen by value and size and need the engineer's confirmation.",
        inputSchema: { csv: z.string().min(1).max(200_000), boards: z.number().int().min(1).default(1) },
      },
      async ({ csv, boards }) => {
        const { rows, skipped, error } = readBom(csv);
        if (error) return textContent(err(error));
        const matches = await matchBom(rows.slice(0, 300), boards);
        let total = 0;
        const hits = matches.filter((m) => m.part);
        const quotes = await quoteLines(hits.map((m) => ({ provider: m.part!.offers[0].provider, part_id: m.part!.offers[0].part_id, need: m.row.qty * boards })));
        const lines = matches.map((m) => {
          const at = quotes[hits.indexOf(m)];
          total += at?.total ?? 0;
          return excludeNone({ ref: m.row.ref, value: m.row.value, need: m.row.qty * boards, status: m.status, reason: m.reason, mpn: m.part?.mpn, part_id: m.part?.offers[0]?.part_id, stock: at?.stock, unit_price: at?.unit, order_qty: at?.order_qty });
        });
        return textContent({ boards, skipped, unmatched: matches.filter((m) => !m.part).length, total_usd: +total.toFixed(2), lines });
      },
    );

    server.registerTool(
      "get_component_details",
      {
        title: "Get Component Details",
        description:
          "Fetch everything known about one component from one provider: every listed specification, " +
          "package, lifecycle status, datasheet URL, pricing and stock. " +
          "Use the provider name and part_id from a search_components offer.",
        inputSchema: {
          provider: z.string(),
          part_id: z.string(),
        },
      },
      async ({ provider, part_id }) => {
        try {
          const p = getProvider(provider);
          const details = await p.fetchDetails(part_id);
          return textContent(excludeNone(details));
        } catch (e) {
          if (e instanceof ProviderError) return textContent(err(String(e)));
          throw e;
        }
      },
    );

    server.registerTool(
      "get_pricing",
      {
        title: "Get Pricing",
        description:
          "Fetch live pricing and stock for a component from one provider. " +
          "Returns quantity price breaks and current availability.",
        inputSchema: {
          provider: z.string(),
          part_id: z.string(),
        },
      },
      async ({ provider, part_id }) => {
        try {
          const p = getProvider(provider);
          const offer = await p.fetchPricing(part_id);
          return textContent(excludeNone(offer));
        } catch (e) {
          if (e instanceof ProviderError) return textContent(err(String(e)));
          throw e;
        }
      },
    );

    server.registerTool(
      "get_datasheet",
      {
        title: "Get Datasheet",
        description:
          "Get the datasheet URL for a component from one provider. The user (or you, " +
          "if you can fetch URLs) can read it for detailed electrical characteristics.",
        inputSchema: {
          provider: z.string(),
          part_id: z.string(),
        },
      },
      async ({ provider, part_id }) => {
        try {
          const p = getProvider(provider);
          const url = await p.fetchDatasheet(part_id);
          return textContent({ part_id, provider, datasheet_url: url });
        } catch (e) {
          if (e instanceof ProviderError) return textContent(err(String(e)));
          throw e;
        }
      },
    );

    server.registerTool(
      "list_projects",
      { title: "List Projects", description: "List the user's saved projects with build quantity and BOM line count.", inputSchema: {} },
      async (_args, extra) => textContent({ projects: await listProjects(extra.authInfo!.clientId) }),
    );

    server.registerTool(
      "create_project",
      {
        title: "Create Project",
        description: "Create a project to hold a BOM.",
        inputSchema: { name: z.string().trim().min(1).max(200), description: z.string().max(1000).nullish(), build_qty: z.number().int().min(1).max(1_000_000).default(1) },
      },
      async (input, extra) => {
        const p = await createProject(extra.authInfo!.clientId, input);
        return textContent({ project_id: p.id, name: p.name, url: `${baseUrl()}/projects/${p.id}` });
      },
    );

    server.registerTool(
      "get_project_bom",
      {
        title: "Get Project BOM",
        description:
          "Read a project's BOM with live price and stock at its build quantity, shortages and lines that still need a part. " +
          "Set format to 'jlcpcb' for the CSV JLCPCB assembly accepts, or 'csv' for a full priced CSV.",
        inputSchema: { project_id: z.string(), format: z.enum(["summary", "jlcpcb", "csv"]).default("summary") },
      },
      async ({ project_id, format }, extra) => {
        const found = await getBom(extra.authInfo!.clientId, project_id);
        if (!found) return textContent(err("Project not found"));
        const { project, lines } = found;
        if (format === "jlcpcb") return { content: [{ type: "text" as const, text: jlcBom(lines) }] };
        const sourced = lines.filter((l) => l.provider && l.part_id);
        const live = await quoteLines(sourced.map((l) => ({ provider: l.provider!, part_id: l.part_id!, need: l.qty_per_board * project.build_qty })));
        const quotes = new Map(sourced.map((l, i) => [l.id, live[i]]));
        if (format === "csv") return { content: [{ type: "text" as const, text: fullBom(lines, project.build_qty, quotes) }] };
        return textContent({
          project: project.name, boards: project.build_qty,
          total_usd: +live.reduce((n, q) => n + (q.total ?? 0), 0).toFixed(2),
          unpriced_lines: lines.length - live.filter((q) => q.total !== null).length,
          url: `${baseUrl()}/projects/${project.id}`,
          lines: lines.map((l) => {
            const q = quotes.get(l.id);
            return excludeNone({
              line_id: l.id, ref: l.ref, qty_per_board: l.qty_per_board, mpn: l.mpn, provider: l.provider, part_id: l.part_id, status: l.sourcing,
              unit_price: q?.unit, order_qty: q?.order_qty, line_total: q?.total === null || !q ? undefined : +q.total.toFixed(4), stock: q?.stock,
              short_by: q && q.stock !== null && q.stock < q.need ? q.need - q.stock : undefined, error: q?.error,
            });
          }),
        });
      },
    );

    server.registerTool(
      "add_to_bom",
      {
        title: "Add to BOM",
        description: "Add parts to a project's BOM. Use provider and part_id from a search result; each part is looked up live first.",
        inputSchema: {
          project_id: z.string(),
          parts: z.array(z.object({ provider: z.string(), part_id: z.string(), ref: z.string().max(4000).nullish().describe("Reference designators, e.g. 'R1, R2'"), qty_per_board: z.number().int().min(1).default(1) })).min(1).max(100),
        },
      },
      async ({ project_id, parts }, extra) => {
        const failed: { part_id: string; error: string }[] = [];
        const lines: NewBomLine[] = [];
        for (const { provider, part_id, ref, qty_per_board } of parts) {
          try {
            const p = await getProvider(provider).fetchDetails(part_id);
            lines.push({
              ref, qty_per_board, mpn: p.mpn, provider, part_id: p.offers[0]?.part_id ?? part_id, description: p.description, sourcing: "matched",
              data: { manufacturer: p.manufacturer, package: p.package, basic: p.basic, datasheet_url: p.datasheet_url },
            });
          } catch (e) {
            if (!(e instanceof ProviderError)) throw e;
            failed.push({ part_id, error: e.message });
          }
        }
        const added = await addLines(extra.authInfo!.clientId, project_id, lines);
        if (!added) return textContent(err("Project not found"));
        return textContent(excludeNone({ added: added.map((l) => ({ line_id: l.id, mpn: l.mpn })), failed: failed.length ? failed : undefined }));
      },
    );

    server.registerTool(
      "import_bom",
      {
        title: "Import BOM",
        description: "Match a BOM CSV to live parts and save every line to a project. Suggested and unmatched lines are flagged for the user to confirm in Meridian.",
        inputSchema: { project_id: z.string(), csv: z.string().min(1).max(200_000) },
      },
      async ({ project_id, csv }, extra) => {
        const user = extra.authInfo!.clientId;
        const found = await getBom(user, project_id);
        if (!found) return textContent(err("Project not found"));
        const { rows, skipped, error } = readBom(csv);
        if (error) return textContent(err(error));
        const matches = await matchBom(rows.slice(0, 300), found.project.build_qty);
        await addLines(user, project_id, matches.map(toBomLine));
        return textContent({ imported: matches.length, skipped, needs_confirmation: matches.filter((m) => m.status === "suggested").length, unmatched: matches.filter((m) => !m.part).map((m) => ({ ref: m.row.ref, value: m.row.value, reason: m.reason })) });
      },
    );

    server.registerTool(
      "update_bom_line",
      {
        title: "Update BOM Line",
        description: "Change a BOM line's references, quantity or part (give provider and part_id together), or remove it.",
        inputSchema: {
          line_id: z.string(), ref: z.string().max(4000).optional(), qty_per_board: z.number().int().min(1).optional(),
          provider: z.string().optional(), part_id: z.string().optional(), remove: z.boolean().default(false),
        },
      },
      async ({ line_id, ref, qty_per_board, provider, part_id, remove }, extra) => {
        const user = extra.authInfo!.clientId;
        if (remove) return textContent((await removeLine(user, line_id)) ? { removed: line_id } : err("BOM line not found"));
        const patch: Partial<BomLine> = { ...(ref !== undefined ? { ref } : {}), ...(qty_per_board ? { qty_per_board } : {}) };
        try {
          if (provider && part_id) {
            const p = await getProvider(provider).fetchDetails(part_id);
            Object.assign(patch, {
              mpn: p.mpn, provider, part_id: p.offers[0]?.part_id ?? part_id, description: p.description ?? null, sourcing: "matched",
              data: { manufacturer: p.manufacturer, package: p.package, basic: p.basic, datasheet_url: p.datasheet_url },
            });
          }
        } catch (e) {
          if (e instanceof ProviderError) return textContent(err(e.message));
          throw e;
        }
        if (!Object.keys(patch).length) return textContent(err("Nothing to change"));
        const line = await updateLine(user, line_id, patch);
        return textContent(line ? { updated: line.id, mpn: line.mpn, qty_per_board: line.qty_per_board } : err("BOM line not found"));
      },
    );

    server.registerTool(
      "recent_searches",
      {
        title: "Recent Searches",
        description:
          "Show this server's recent search history (query, timestamp, providers used, " +
          "result count). History is in-memory only — no component data is ever stored.",
        inputSchema: {},
      },
      async () => textContent({ searches: history() }),
    );
  },
  { serverInfo: { name: "meridian", version: "1.0.0" }, instructions: INSTRUCTIONS },
  { basePath: "/api" },
);

/**
 * Verifies the `Authorization: Bearer <...>` header two ways: the static
 * per-user key from the MCP modal (mcp_api_keys, for the CLI/JSON-config
 * path), or a short-lived OAuth access token (mcp_oauth_grants, for the
 * "Add custom connector" GUI flow — see app/oauth/authorize + app/api/oauth/*).
 * Uses the service-role client since callers here carry no Supabase session.
 */
async function verifyToken(_req: Request, bearerToken?: string) {
  if (!bearerToken) return undefined;
  if (isLocalMode()) {
    const { mcp_key } = await readLocal();
    const same = mcp_key && mcp_key.length === bearerToken.length && timingSafeEqual(Buffer.from(mcp_key), Buffer.from(bearerToken));
    return same ? { token: bearerToken, clientId: LOCAL_USER, scopes: [] } : undefined;
  }
  if (!isServiceRoleConfigured()) {
    console.error("SUPABASE_SERVICE_ROLE_KEY is not set — rejecting all MCP requests.");
    return undefined;
  }
  const admin = createAdminClient();

  if (bearerToken.startsWith("mcp_at_")) {
    // Validity depends only on the access token's own expiry — refreshing
    // rotates and revokes the *refresh* token on this row (theft detection
    // for reuse), but a still-live access token issued alongside it must
    // keep working until it naturally expires, independent of that.
    const { data } = await admin
      .from("mcp_oauth_grants")
      .select("user_id, access_token_expires_at")
      .eq("access_token_hash", hashToken(bearerToken))
      .maybeSingle();
    if (!data) return undefined;
    if (new Date(data.access_token_expires_at).getTime() < Date.now()) return undefined;
    return { token: bearerToken, clientId: data.user_id, scopes: [] };
  }

  const { data } = await admin
    .from("mcp_api_keys")
    .select("user_id")
    .eq("api_key", bearerToken)
    .maybeSingle();
  if (!data) return undefined;
  return { token: bearerToken, clientId: data.user_id, scopes: [] };
}

const authedHandler = withMcpAuth(handler, verifyToken, {
  required: true,
  resourceMetadataPath: "/.well-known/oauth-protected-resource",
});

export { authedHandler as GET, authedHandler as POST, authedHandler as DELETE };
