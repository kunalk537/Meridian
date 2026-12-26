/**
 * Search coordinator: parse the request, ask every enabled source at once,
 * merge by part number, then check and rank each part against the constraints.
 */
import { type CatalogHits, type Facet, type Filters, lexicon, searchCatalog, type Sort } from "../catalog/search";
import { catalog, type CatalogStatus, catalogStatus } from "../catalog/sync";
import { queryLike } from "./alternates";
import { categoryForSection } from "./categories";
import { Capability, type ComponentResult, excludeNone, type SearchQuery } from "./models";
import { allProviders, getProvider, type Provider, ProviderError } from "./providers/registry";
import { distributorKeyword, type ParsedQuery, parseQuery } from "./query";
import { priceAt, rank } from "./rank";
import { normalizeSpecs } from "./specs";

export interface SkipReason { provider: string; reason: string }
export interface SourceReport { provider: string; display_name: string; ms: number; count: number; error?: string }
interface HistoryEntry { query: string; timestamp: string; providers: string[]; result_count: number }

const HISTORY_MAX = 50;
const historyRing: HistoryEntry[] = [];

export function resolveProviders(
  names: string[] | null | undefined,
  capability: Capability,
): { usable: Provider[]; skipped: SkipReason[] } {
  const explicit = Boolean(names?.length);
  const usable: Provider[] = [];
  const skipped: SkipReason[] = [];
  for (const p of explicit ? names!.map((n) => getProvider(n)) : allProviders().values()) {
    if (!p.capabilities.has(capability)) {
      if (explicit) skipped.push({ provider: p.name, reason: `does not support ${capability}` });
    } else if (!p.isConfigured()) {
      skipped.push({ provider: p.name, reason: p.missingConfig() ?? "not configured" });
    } else usable.push(p);
  }
  return { usable, skipped };
}

/** Merge results from different providers that refer to the same part number. */
function merge(results: ComponentResult[]): ComponentResult[] {
  const merged = new Map<string, ComponentResult>();
  for (const r of results) {
    const mpn = r.mpn.trim().toUpperCase();
    const first = r.offers[0];
    const existing = merged.get(mpn);
    // Commodity numbers are reused: two makers' "2N7002" are different parts.
    const maker = (x: ComponentResult) => x.manufacturer?.toLowerCase().slice(0, 4);
    const clash = existing && (existing.offers.some((o) => o.provider === first?.provider) || (maker(existing) && maker(r) && maker(existing) !== maker(r)));
    if (!mpn || clash || !existing) {
      merged.set(existing || !mpn ? `${mpn}#${first?.provider}:${first?.part_id}` : mpn, structuredClone(r));
      continue;
    }
    existing.offers.push(...r.offers);
    for (const k of ["manufacturer", "description", "category", "package", "datasheet_url", "image_url"] as const) existing[k] ||= r[k];
    existing.specifications = { ...r.specifications, ...existing.specifications };
    existing.norm = { ...r.norm, ...existing.norm };
    existing.basic ||= r.basic;
  }
  return [...merged.values()];
}

const LIVE_TOP = 10;

/** Replaces snapshot offers with current ones; keeps the snapshot if the source is slow. */
async function refresh(part: ComponentResult): Promise<boolean> {
  let changed = false;
  await Promise.all(part.offers.map(async (o, i) => {
    if (!o.approx) return;
    const late = new Promise<null>((r) => setTimeout(r, 5000, null));
    const fresh = await Promise.race([getProvider(o.provider).fetchPricing(o.part_id).catch(() => null), late]);
    if (fresh?.price_breaks.length) { part.offers[i] = fresh; changed = true; }
  }));
  return changed;
}

export interface SearchOptions {
  providers?: string[] | null;
  /** Constraint ids the user has relaxed. */
  relaxed?: string[];
  qty?: number | null;
  /** How many leading parts to re-price live. */
  live?: number;
  /** Narrowing by facet; see Facet in catalog/search.ts. */
  filters?: Filters;
  sort?: Sort | null;
  facets?: boolean;
}

export interface SearchResponse {
  query: ParsedQuery;
  qty: number;
  results: ComponentResult[];
  sources: SourceReport[];
  providers_searched: string[];
  providers_skipped: SkipReason[];
  /** Parts that fit, of which `results` holds the leading ones. Null when only live lookups ran. */
  total: number | null;
  confirmed: number | null;
  facets: Facet[];
  catalog: CatalogStatus;
}

export async function search(query: SearchQuery, opts: SearchOptions = {}): Promise<SearchResponse> {
  const { usable, skipped } = resolveProviders(opts.providers, Capability.SEARCH);
  const db = usable.some((p) => p.name === "lcsc") ? catalog() : null;
  let full = query.parsed ?? parseQuery(query.keyword, db ? lexicon(db) : undefined);
  if (full.like) full = await expandLike(full, db);
  if (query.manufacturer) full = { ...full, constraints: [...full.constraints, { id: "maker:arg", label: "Maker", display: query.manufacturer, op: "text", field: "maker", pattern: escapeRe(query.manufacturer) }] };
  if (query.in_stock_only) full = { ...full, in_stock: true };
  const relaxed = new Set(opts.relaxed ?? []);
  const active: ParsedQuery = {
    ...full,
    constraints: full.constraints.filter((c) => !relaxed.has(c.id)),
    in_stock: full.in_stock && !relaxed.has("stock"),
    max_price: relaxed.has("price") ? null : full.max_price,
  };
  const qty = opts.qty ?? full.qty ?? 1;

  const sources: SourceReport[] = [];
  if (db && active.category === "mcu") await addInterfaces(db, active);
  let hits: CatalogHits | null = null;
  if (db) {
    const t = performance.now();
    hits = searchCatalog(db, active, { qty, limit: query.max_results, filters: opts.filters, sort: opts.sort, facets: opts.facets });
    sources.push({ provider: "lcsc", display_name: "JLCPCB / LCSC", ms: Math.round(performance.now() - t), count: hits.total });
    if (hits.notes.length) full = { ...full, notes: [...full.notes, ...hits.notes] };
  }
  // The catalogue lists what is in stock; a number it lacks may still exist, so ask live too.
  const askLive = !db || hits!.considered === 0 ||
    (active.mpn !== null && (!hits!.found || bare(active.mpn).length >= 10) && !db.has(active.mpn));
  const batches = await Promise.all(
    usable.filter((p) => p.name !== "lcsc" || askLive).map(async (p) => {
      const t = performance.now();
      const report = (count: number, error?: string) =>
        sources.push({ provider: p.name, display_name: p.displayName, ms: Math.round(performance.now() - t), count, ...(error ? { error } : {}) });
      try {
        // Only LCSC can use the structured intent; the others take keywords.
        const slow = new Promise<never>((_, no) => setTimeout(no, p.name === "lcsc" && db ? 5000 : 30_000, new ProviderError("took too long to answer")));
        const found = await Promise.race([slow, p.search({ ...query, keyword: p.name === "lcsc" ? query.keyword : distributorKeyword(active), parsed: active })]);
        if (p.name === "lcsc" && db)
          return found.filter((r) => (!active.mpn || bare(r.mpn).startsWith(bare(active.mpn))) && !db.part(r.offers[0].part_id));
        report(found.length);
        return found;
      } catch (e) {
        report(0, e instanceof ProviderError ? e.message : `unexpected error: ${String(e)}`);
        return [];
      }
    }),
  );

  const parts = merge(
    batches.flat().map((r) => ({ ...r, norm: r.norm ?? normalizeSpecs(active.category ?? categoryForSection(r.category ?? ""), r.specifications, r.description) })),
  );
  // Filters and sorting apply to the catalogue; other sources join only the plain ranking.
  const narrowed = Boolean(opts.sort || Object.values(opts.filters ?? {}).some((v) => v.some(Boolean)));
  let results = hits && (!parts.length || narrowed) ? hits.results : rank(hits ? merge([...hits.results, ...parts]) : parts, active, qty);
  // Fresh prices can reorder the leaders, so settle whoever moved up as well.
  const live = Math.min(opts.live ?? LIVE_TOP, query.max_results);
  for (let pass = 0; live && !narrowed && pass < 2; pass++) {
    const changed = await Promise.all(results.slice(0, pass ? 3 : live).map(refresh));
    if (!changed.some(Boolean)) break;
    results = rank(results, active, qty);
  }
  results = results.slice(0, query.max_results);

  historyRing.unshift({
    query: query.keyword, timestamp: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    providers: usable.map((p) => p.name), result_count: results.length,
  });
  historyRing.length = Math.min(historyRing.length, HISTORY_MAX);

  return {
    query: full,
    qty,
    results: results.map((r) => excludeNone(r)),
    sources,
    providers_searched: usable.map((p) => p.name),
    providers_skipped: skipped,
    total: hits ? hits.total + (narrowed ? 0 : parts.length) : null,
    confirmed: hits?.confirmed ?? null,
    facets: hits?.facets ?? [],
    catalog: catalogStatus(),
  };
}

const bare = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const asked = new Set<string>();

/** The catalogue doesn't list which peripherals a microcontroller has; JLCSearch does for many. */
async function addInterfaces(db: NonNullable<ReturnType<typeof catalog>>, q: ParsedQuery) {
  const want = q.constraints.filter((c) => c.op === "text" && /^(CAN|USB)$/.test(c.label)).map((c) => c.label);
  const key = `${db.created}:${want.join()}`;
  if (!want.length || asked.has(key)) return;
  const found = getProvider("lcsc").search({ keyword: "microcontroller", in_stock_only: false, max_results: 100, parsed: { ...q, mpn: null, constraints: q.constraints.filter((c) => want.includes(c.label)) } });
  const rows = await Promise.race([found.catch(() => null), new Promise<null>((r) => setTimeout(r, 5000, null))]);
  if (!rows) return;
  asked.add(key);
  for (const r of rows) if (r.specifications?.Interfaces) db.enrich(Number(r.offers[0].part_id.slice(1)), { name: "Interfaces", text: r.specifications.Interfaces });
}

/** "alternative to X" → the specs of X as constraints. */
async function expandLike(q: ParsedQuery, db: ReturnType<typeof catalog>): Promise<ParsedQuery> {
  const asked = q.like!;
  let part: ComponentResult | undefined;
  if (db) {
    const near = searchCatalog(db, { ...parseQuery(asked), mpn: asked, category: null, constraints: [] }, { qty: 1, limit: 1, facets: false });
    if (near.found) part = near.results[0];
  }
  part ??= (await getProvider("lcsc").search({ keyword: asked, in_stock_only: false, max_results: 5 }).catch(() => []))[0];
  const like = part && queryLike(part, { samePackage: /drop.?in|pin.?compat|same package|replace/i.test(q.raw) });
  if (!part || !like) return { ...q, like: undefined, mpn: asked, notes: [...q.notes, `Couldn’t find the specs of ${asked} to match against.`] };
  const said = new Set(q.constraints.map((c) => c.spec ?? c.label));
  const at = priceAt(part.offers, 1);
  const cheaper = /cheaper/i.test(q.raw) ? at : null;
  return {
    ...q, category: like.category, category_label: like.category_label, exclude: part.mpn,
    constraints: [...q.constraints, ...like.constraints.filter((c) => !said.has(c.spec ?? c.label))],
    in_stock: true, max_price: q.max_price ?? (cheaper ? +(cheaper.unit * 0.999).toPrecision(4) : null),
    notes: [...q.notes, `Parts that match ${part.mpn} or better it${cheaper ? `, for less than its $${cheaper.unit}` : ""}. Relax a requirement to widen the list.`],
  };
}

export function history(): HistoryEntry[] {
  return [...historyRing];
}
