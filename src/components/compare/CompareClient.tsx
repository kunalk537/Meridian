"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueries, useMutation } from "@tanstack/react-query";
import { CopilotBar } from "@/components/copilot/CopilotBar";
import { Spinner } from "@/components/meridian";
import { AddToBom } from "@/components/projects/AddToBom";
import { api } from "@/lib/api-client";
import { SPEC_LABEL, type SpecKey } from "@/lib/domain/categories";
import type { ComponentDetails } from "@/lib/domain/models";
import { specTable } from "@/lib/domain/specs";
import { priceAt, totalStock } from "@/lib/domain/rank";
import { useEnabledProviders } from "@/lib/hooks/data";
import { MAX_COMPARE, useCompare } from "@/lib/hooks/useCompare";
import { useToast } from "@/lib/hooks/useToast";
import { cn, formatUsd } from "@/lib/utils";

/** Which direction is better, for specs where one direction plainly is. */
const BETTER: Partial<Record<SpecKey, "low" | "high">> = {
  rdson: "low", qg: "low", iq: "low", noise: "low", vos: "low", dcr: "low", vf: "low", tolerance: "low",
  iout: "high", id: "high", irating: "high", gbw: "high", flash: "high", ram: "high", clock: "high", gpio: "high", power: "high",
};

function bestIndexes(values: (number | null)[], dir: "low" | "high"): number[] {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return [];
  const best = dir === "low" ? Math.min(...known) : Math.max(...known);
  const at = values.flatMap((v, i) => (v === best ? [i] : []));
  return at.length === values.length ? [] : at; // a tie across the board isn't a win
}

export function CompareClient() {
  const { items, remove, clear, toggle, full } = useCompare();
  const { enabled } = useEnabledProviders();
  const { toast } = useToast();
  const [draft, setDraft] = useState("");
  const [qty, setQty] = useState(100);

  const queries = useQueries({
    queries: items.map((it) => ({ queryKey: ["part", it.provider, it.part_id], queryFn: () => api.part(it.provider, it.part_id), staleTime: 5 * 60_000, retry: false })),
  });
  const cols = items.map((item, i) => ({ item, part: queries[i].data, error: queries[i].error }));
  const parts = cols.flatMap((c) => (c.part ? [c.part] : []));

  const add = useMutation({
    mutationFn: (q: string) => api.search({ keyword: q, providers: enabled, max_results: 1 }),
    onSuccess: (r) => {
      const hit = r.results[0];
      if (!hit) return toast("No part found", "warn");
      const { provider, part_id } = hit.offers[0];
      if (items.some((i) => i.part_id === part_id)) return toast(`${hit.mpn} is already here`, "warn");
      toggle({ provider, part_id, mpn: hit.mpn });
      setDraft("");
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });

  const row = (label: string, text: (p: ComponentDetails) => string, value?: (p: ComponentDetails) => number | null, dir: "low" | "high" = "low") => ({
    label,
    cells: cols.map((c) => (c.part ? text(c.part) : "")),
    best: value ? bestIndexes(cols.map((c) => (c.part ? value(c.part) : null)), dir) : [],
  });
  const normKeys = [...new Set(parts.flatMap((p) => Object.keys(p.norm ?? {})))] as SpecKey[];
  // Listed rows that aren't already a headline spec above.
  const specKeys = [...new Set(parts.flatMap((p) => specTable(p).filter((s) => !s.key || !p.norm?.[s.key]).map((s) => s.label)))];
  const n = qty || 1;
  const rows = [
    row(`Unit price @ ${n}`, (p) => formatUsd(priceAt(p.offers, n)?.unit), (p) => priceAt(p.offers, n)?.unit ?? null, "low"),
    row("Stock", (p) => totalStock(p.offers).toLocaleString("en-US"), (p) => totalStock(p.offers), "high"),
    row("Package", (p) => p.package ?? "—"),
    ...normKeys.map((k) => row(SPEC_LABEL[k], (p) => p.norm?.[k]?.text ?? "—", BETTER[k] ? (p) => (BETTER[k] === "low" ? p.norm?.[k]?.min : p.norm?.[k]?.max) ?? null : undefined, BETTER[k])),
    ...specKeys.map((k) => row(k, (p) => p.specifications[k] ?? "—")),
  ];
  const grid = { gridTemplateColumns: `130px repeat(${items.length},minmax(170px,1fr))` };

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 pb-32 md:px-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <h1 className="h1">Compare parts</h1>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[12px] text-ink2">Quantity
            <input className="inp w-[90px] px-2 py-1.5 text-[12px]" inputMode="numeric" value={qty || ""} onChange={(e) => setQty(parseInt(e.target.value, 10) || 0)} />
          </label>
          {!full && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim() && !add.isPending) add.mutate(draft.trim()); }}>
              <input className="inp w-[210px] px-2.5 py-1.5 text-[12px]" aria-label="Part number to add" placeholder="Part number to add" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <button className="btn sm pri" disabled={add.isPending}>{add.isPending ? "Finding…" : "Add"}</button>
            </form>
          )}
          {items.length > 0 && <button className="btn sm" onClick={clear}>Clear all</button>}
        </div>
      </div>

      {!items.length ? (
        <div className="panel p-9 text-center text-[13px] text-ink2">Add up to {MAX_COMPARE} parts by part number, or press Compare on any search result.</div>
      ) : (
        <>
          <div className="panel overflow-x-auto">
            <div style={{ minWidth: 130 + items.length * 190 }}>
              <div className="trow items-start" style={grid}>
                <span />
                {cols.map(({ item, part, error }) => (
                  <div key={item.part_id} className="min-w-0">
                    <Link className="mono break-words text-[13.5px] font-bold text-ink no-underline hover:text-acc" href={`/parts/${item.provider}/${encodeURIComponent(item.part_id)}`}>{item.mpn}</Link>
                    <div className="mt-0.5 min-h-4 text-[11.5px] text-ink3">{part ? part.manufacturer : error ? <span className="text-bad">{error.message}</span> : <Spinner />}</div>
                    <div className="mt-2 flex gap-1.5">
                      {part && <AddToBom part={part} label="BOM" />}
                      <button className="btn sm" onClick={() => remove(item.part_id)} aria-label={`Remove ${item.mpn}`}>Remove</button>
                    </div>
                  </div>
                ))}
              </div>
              {parts.length > 0 && rows.map((r) => (
                <div key={r.label} className="trow" style={{ ...grid, paddingTop: 8, paddingBottom: 8 }}>
                  <span className="text-[12px] text-ink2">{r.label}</span>
                  {r.cells.map((c, i) => (
                    <span key={items[i].part_id} className={cn("mono text-[12px]", r.best.includes(i) && "font-bold text-ok")}>{c}{r.best.includes(i) && <span className="ml-1.5 text-[10px] font-normal">best</span>}</span>
                  ))}
                </div>
              ))}
            </div>
          </div>
          {parts.length > 1 && <div className="mt-4"><CopilotBar parts={parts} qty={n} presets={["Which should I pick?", "Which is cheapest?", "Which has the most stock?"]} /></div>}
        </>
      )}
    </div>
  );
}
