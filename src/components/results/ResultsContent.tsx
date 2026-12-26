"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CopilotBar } from "@/components/copilot/CopilotBar";
import { Lbl, Spinner } from "@/components/meridian";
import { FilterRail } from "@/components/results/RightRail";
import { ResultsTable, type SortKey } from "@/components/results/ResultsTable";
import { api } from "@/lib/api-client";
import type { Filters, Sort } from "@/lib/catalog/search";
import { categoryById, SPEC_LABEL, SPECS, type SpecKey } from "@/lib/domain/categories";
import type { ComponentResult } from "@/lib/domain/models";
import { parseQuery } from "@/lib/domain/query";
import { useEnabledProviders, useSearchHistory } from "@/lib/hooks/data";
import { cn } from "@/lib/utils";

const PAGE = 40;
const MAX = 300;

/** Specs the family is chosen by, then whatever else most of these parts state. */
function columnsFor(category: string | null, asked: SpecKey[], results: ComponentResult[]): SpecKey[] {
  const count = new Map<SpecKey, number>();
  for (const r of results) for (const k of Object.keys(r.norm ?? {})) count.set(k, (count.get(k) ?? 0) + 1);
  const families = new Set(results.map((r) => r.family));
  const family = category ?? (families.size === 1 ? [...families][0] : null) ?? null;
  const preferred = categoryById(family)?.columns ?? [...count].filter(([k]) => k !== "pins" && k !== "temp").sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return [...new Set([...asked, ...preferred])].filter((k) => count.has(k)).slice(0, 6);
}

function readFilters(text: string | null): Filters {
  try {
    const v = JSON.parse(text ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

export function ResultsContent() {
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q")?.trim() ?? "";
  const qtyParam = Number(params.get("qty")) || null;
  const relaxed = useMemo(() => params.getAll("relax"), [params]);
  const filters = useMemo(() => readFilters(params.get("f")), [params]);
  const sortText = params.get("sort");
  const sort: Sort | null = useMemo(() => { const [by, dir] = (sortText ?? "").split(":"); return by ? { by, dir: dir === "desc" ? "desc" : "asc" } : null; }, [sortText]);
  const { ready, enabled, catalog } = useEnabledProviders();
  const { record } = useSearchHistory();
  const [draft, setDraft] = useState(q);
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => { setDraft(q); }, [q]);
  useEffect(() => { setLimit(PAGE); }, [params]);
  useEffect(() => { if (!q) router.replace("/search"); }, [q, router]);

  // Everything that shapes the list lives in the address, so Back and sharing keep it.
  const go = (next: { q?: string; qty?: number | null; relax?: string[]; filters?: Filters; sort?: Sort | null }) => {
    const p = new URLSearchParams({ q: next.q ?? q });
    const n = next.qty === undefined ? qtyParam : next.qty;
    if (n) p.set("qty", String(n));
    if (next.q === undefined) {
      for (const r of next.relax ?? relaxed) p.append("relax", r);
      const f = next.filters ?? filters;
      if (Object.keys(f).length) p.set("f", JSON.stringify(f));
      const s = next.sort === undefined ? sort : next.sort;
      if (s) p.set("sort", `${s.by}:${s.dir}`);
    }
    router.push(`/results?${p}`, { scroll: false });
  };
  const setFilter = (key: string, values: string[]) => {
    const next = { ...filters };
    if (values.length) next[key] = values;
    else delete next[key];
    go({ filters: next });
  };

  const search = useQuery({
    queryKey: ["search", q, qtyParam, relaxed, enabled, filters, sort, limit, catalog?.state, catalog?.as_of],
    queryFn: () => api.search({ keyword: q, qty: qtyParam, relaxed, providers: enabled, filters, sort, max_results: limit }),
    enabled: Boolean(q) && ready && enabled.length > 0,
    staleTime: 5 * 60_000,
    retry: false,
    // Keep the table up while a filter or quantity changes, not across new searches.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === q ? keepPreviousData(prev) : undefined),
  });
  const data = search.data;

  const recorded = useRef("");
  useEffect(() => {
    if (!data || search.isPlaceholderData || recorded.current === q) return;
    recorded.current = q;
    record.mutate({ query: q, providers: data.providers_searched, result_count: data.total ?? data.results.length });
  }, [data, q, record, search.isPlaceholderData]);

  // The same parser runs here, so the interpretation shows before results land.
  const parsed = useMemo(() => data?.query ?? parseQuery(q), [data, q]);
  const qty = data?.qty ?? qtyParam ?? parsed.qty ?? 1;
  const results = useMemo(() => data?.results ?? [], [data]);
  const columns = useMemo(() => {
    const asked = [...parsed.constraints.flatMap((c) => (c.spec ? [c.spec] : [])), ...parsed.prefer.flatMap((p) => (p.spec === "price" ? [] : [p.spec]))];
    return columnsFor(parsed.category, sort && SPECS[sort.by] ? [sort.by, ...asked] : asked, results);
  }, [parsed, results, sort]);

  const good = results.filter((r) => r.match?.fit !== "fails");
  const misses = results.filter((r) => r.match?.fit === "fails");
  const top = !sort && results[0]?.match && results[0].match.fit === "meets" ? results[0].offers[0].part_id : null;
  const onSort = (key: SortKey) => {
    if (key === "fit") return go({ sort: null });
    // First click puts the usually-wanted end on top; the second reverses; the third clears.
    const first = key === "price" || SPECS[key]?.op === "max" ? "asc" : "desc";
    if (sort?.by !== key) return go({ sort: { by: key, dir: first } });
    go({ sort: sort.dir === first ? { by: key, dir: first === "asc" ? "desc" : "asc" } : null });
  };
  const table = { columns, qty, sort: { key: (sort?.by ?? "fit") as SortKey, dir: (sort?.dir === "asc" ? 1 : -1) as 1 | -1 }, onSort, topId: top };

  const chips = [
    ...parsed.constraints.map((c) => ({ id: c.id, label: c.label, text: c.display })),
    ...(parsed.in_stock ? [{ id: "stock", label: "Stock", text: "In stock" }] : []),
    ...(parsed.max_price !== null ? [{ id: "price", label: "Price", text: `≤ $${parsed.max_price}` }] : []),
  ];
  const label = (key: string) => (key.startsWith("spec:") ? SPEC_LABEL[key.slice(5)] : key.startsWith("attr:") ? key.slice(5) : { maker: "Manufacturer", package: "Package", section: "Type", price: "Price ($)", stock: "Stock" }[key]) ?? key;
  const range = (key: string) => key === "price" || key.startsWith("spec:");
  const number = (n: number) => n.toLocaleString("en-US");
  const total = data?.total ?? null;

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 pb-32 md:px-8">
      <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) go({ q: draft.trim() }); }}>
        <input className="inp flex-1" aria-label="Search" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button className="btn pri">Search</button>
      </form>

      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        {(parsed.mpn || parsed.category_label) && <span className="tag acc">{parsed.mpn ?? parsed.category_label}</span>}
        {chips.map((c) => {
          const off = relaxed.includes(c.id);
          return (
            <span key={c.id} className={cn("chip", off && "rx opacity-60")}>
              <span className="text-ink3">{c.label}</span>
              <span className={cn(off && "line-through")}>{c.text}</span>
              <button className="chipb" onClick={() => go({ relax: off ? relaxed.filter((r) => r !== c.id) : [...relaxed, c.id] })}>{off ? "Restore" : "Relax"}</button>
            </span>
          );
        })}
        {parsed.prefer.map((p) => <span key={p.spec} className="chip"><span className="text-ink3">Prefer</span><span>{p.label}</span></span>)}
        <span className="flex-1" />
        <label className="flex items-center gap-2 text-[12px] text-ink2">
          Quantity
          <input key={qty} className="inp w-[90px] px-2 py-1.5 text-[12px]" inputMode="numeric" defaultValue={qty}
            onBlur={(e) => { const n = parseInt(e.target.value, 10); if (n > 0 && n !== qty) go({ qty: n }); }}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        </label>
      </div>
      {catalog?.state === "building" && (
        <p className="mb-3 mt-0 border-l-2 border-warn pl-3 text-[12.5px] text-ink2" role="status">
          {catalog.error ? `The parts catalogue couldn't be downloaded (${catalog.error}). Meridian will try again; until then results come from live lookups only.`
            : `Building the parts catalogue, ${Math.round(catalog.progress * 100)}% done. Until it's ready, results come from slower live lookups with fewer specs. This page will refresh itself.`}
        </p>
      )}
      {parsed.notes.map((n) => <p key={n} className="mb-3 mt-0 border-l-2 border-acc pl-3 text-[12.5px] text-ink2">{n}</p>)}
      {parsed.leftover.length > 0 && Boolean(parsed.category) && (
        <p className="mb-3 mt-0 text-[12px] text-ink3">Not used in the search: {parsed.leftover.join(", ")}</p>
      )}

      {ready && !enabled.length ? (
        <div className="panel p-8 text-center text-ink2">Every source is switched off. Turn one on under Sources to search.</div>
      ) : search.isError ? (
        <div className="panel p-8 text-center">
          <p className="mt-0 text-ink2">The search failed: {search.error.message}</p>
          <button className="btn" onClick={() => search.refetch()}>Try again</button>
        </div>
      ) : !data ? (
        <div className="panel flex items-center gap-3 p-8 text-ink2" role="status"><Spinner /> Searching…</div>
      ) : !results.length && !Object.keys(filters).length ? (
        <Empty query={q} errors={data.sources.filter((s) => s.error).map((s) => `${s.display_name}: ${s.error}`)} understood={Boolean(parsed.category || parsed.mpn)} onTry={(t) => go({ q: t })} onRetry={() => search.refetch()} />
      ) : (
        <div className={cn("grid items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)]", search.isPlaceholderData && "opacity-60")}>
          <FilterRail data={data} filters={filters} onChange={setFilter} onClear={() => go({ filters: {} })} />
          <div className="flex min-w-0 flex-col gap-3.5">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink2">
              {total !== null && good.length > 0 && (
                <span>
                  <strong className="text-ink">{number(total)}</strong> {total === 1 ? "part fits" : "parts fit"}
                  {chips.length > 0 && data.confirmed !== null && data.confirmed < total && `, ${number(data.confirmed)} confirmed on every limit`}
                </span>
              )}
              {Object.entries(filters).map(([k, v]) => (
                <button key={k} className="chip cursor-pointer" onClick={() => setFilter(k, [])} title="Remove this filter">
                  <span className="text-ink3">{label(k)}</span>
                  <span>{k === "stock" ? `≥ ${number(qty)}` : range(k) ? (v[0] && v[1] ? `${v[0]} to ${v[1]}` : v[0] ? `≥ ${v[0]}` : `≤ ${v[1]}`) : v.join(", ")}</span>
                  <span aria-hidden>×</span>
                </button>
              ))}
            </div>
            {good.length > 0 ? <ResultsTable results={good} {...table} /> : (
              <div className="panel p-5 text-[13px] text-ink2">{misses.length ? "Nothing meets every limit. These come closest; relax a limit above to widen the search." : "Your filters hide every part."}</div>
            )}
            {misses.length > 0 && <ResultsTable results={misses} {...table} />}
            {total !== null && good.length < total && good.length >= limit && limit < MAX && (
              <button className="btn self-center" disabled={search.isFetching} onClick={() => setLimit(Math.min(MAX, limit + PAGE))}>{search.isFetching ? "Loading…" : `Show more (${number(good.length)} of ${number(total)})`}</button>
            )}
            {total !== null && good.length >= MAX && <p className="m-0 text-center text-[12px] text-ink3">Showing the first {MAX}. Filter or sort to see the others.</p>}
            {results.length > 0 && <CopilotBar key={q} parts={results} request={q} qty={qty} presets={["Which should I pick?", "Which is cheapest?", "Which has the most stock?"]} />}
            <p className="m-0 text-[11.5px] text-ink3">
              {data.catalog.as_of && total !== null && `Prices and stock as of ${new Date(data.catalog.as_of).toLocaleDateString("en-US", { month: "short", day: "numeric" })}; open a part for the live figures. `}
              {results.some((r) => Object.values(r.norm ?? {}).some((s) => s?.inferred)) && "Dotted values were read from an unlabelled description. Confirm them in the datasheet."}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Empty({ query, errors, understood, onTry, onRetry }: { query: string; errors: string[]; understood: boolean; onTry: (q: string) => void; onRetry: () => void }) {
  return (
    <div className="panel p-8 text-center">
      {errors.length ? (
        <>
          <p className="mt-0 font-semibold">Your sources didn&apos;t respond.</p>
          <p className="text-[12.5px] text-ink2">{errors.join(" ")}</p>
          <button className="btn" onClick={onRetry}>Try again</button>
        </>
      ) : (
        <>
          <Lbl>No parts found for “{query}”</Lbl>
          <p className="text-[13px] text-ink2">{understood ? "Relax a limit, or check the part number." : "Name the type of part and the limits that matter, for example:"}</p>
          {!understood && (
            <div className="flex flex-wrap justify-center gap-2">
              {["hall effect sensor", "24V to 5V regulator, 3A", "N-channel MOSFET 60V 30A"].map((s) => <button key={s} className="sug" onClick={() => onTry(s)}>{s}</button>)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
