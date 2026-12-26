"use client";

import { useState } from "react";
import { Lbl } from "@/components/meridian";
import type { SearchResponse } from "@/lib/api-client";
import type { Facet, Filters } from "@/lib/catalog/search";
import { useModals } from "@/lib/hooks/useModals";
import { cn } from "@/lib/utils";

type Set = (key: string, values: string[]) => void;

/** Two free-text ends: "10m", "4.7k" and "3.3 V" all work. */
export function RangeInputs({ label, value, low, high, onChange }: { label: string; value: string[]; low: string; high: string; onChange: (v: string[]) => void }) {
  const [lo = "", hi = ""] = value;
  const save = (i: 0 | 1, text: string) => {
    const next = [lo, hi];
    if (next[i] === text.trim()) return;
    next[i] = text.trim();
    onChange(next.some(Boolean) ? next : []);
  };
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="lbl mb-1.5 p-0">{label}</legend>
      <div className="grid grid-cols-2 gap-1.5">
        {([[0, lo, low, "Min"], [1, hi, high, "Max"]] as const).map(([i, v, hint, end]) => (
          <input key={`${i}${v}`} className="inp min-w-0 px-2 py-1.5 text-[11.5px]" aria-label={`${label} ${end.toLowerCase()}`} placeholder={hint || end} defaultValue={v}
            onBlur={(e) => save(i, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        ))}
      </div>
    </fieldset>
  );
}

function Choice({ facet, picked, onChange }: { facet: Extract<Facet, { kind: "choice" }>; picked: string[]; onChange: (v: string[]) => void }) {
  const [all, setAll] = useState(false);
  const [find, setFind] = useState("");
  const match = facet.options.filter((o) => o.value.toLowerCase().includes(find.trim().toLowerCase()));
  const shown = all || find ? match : [...match.filter((o) => picked.includes(o.value)), ...match.filter((o) => !picked.includes(o.value))].slice(0, 6);
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="lbl mb-1.5 p-0">{facet.label}</legend>
      {facet.options.length > 12 && <input className="inp mb-1 px-2 py-1 text-[11.5px]" aria-label={`Find ${facet.label.toLowerCase()}`} placeholder="Find" value={find} onChange={(e) => setFind(e.target.value)} />}
      <div className={cn((all || find) && "max-h-[240px] overflow-y-auto")}>
        {shown.map((o) => (
          <label key={o.value} className="flex cursor-pointer items-center gap-2 py-0.5 text-[12px] text-ink2 hover:text-ink">
            <input type="checkbox" className="accent-[var(--acc)]" checked={picked.includes(o.value)}
              onChange={() => onChange(picked.includes(o.value) ? picked.filter((x) => x !== o.value) : [...picked, o.value])} />
            <span className="flex-1 truncate" title={o.value}>{o.value}</span>
            <span className="mono text-[10px] text-ink3">{o.count.toLocaleString("en-US")}</span>
          </label>
        ))}
      </div>
      {!find && facet.options.length > 6 && <button className="chipb mt-1" onClick={() => setAll(!all)}>{all ? "Fewer" : `${facet.options.length - 6} more`}</button>}
    </fieldset>
  );
}

export function FilterRail({ data, filters, onChange, onClear }: { data: SearchResponse; filters: Filters; onChange: Set; onClear: () => void }) {
  const { open } = useModals();
  const active = Object.keys(filters).length > 0;
  const [show, setShow] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      {data.total !== null && (
        <div className="panel">
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <Lbl>Filters</Lbl>
            <span className="flex gap-1.5">
              {active && <button className="chipb" onClick={onClear}>Clear</button>}
              <button className="chipb lg:hidden" aria-expanded={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
            </span>
          </div>
          <div className={cn("flex-col gap-4 p-3.5 lg:flex", show ? "flex" : "hidden")}>
            <label className="flex cursor-pointer items-center gap-2 text-[12px]">
              <input type="checkbox" className="accent-[var(--acc)]" checked={Boolean(filters.stock)} onChange={() => onChange("stock", filters.stock ? [] : ["yes"])} />
              Enough stock for {data.qty.toLocaleString("en-US")}
            </label>
            <RangeInputs label="Unit price ($)" value={filters.price ?? []} low="Min" high="Max" onChange={(v) => onChange("price", v)} />
            {data.facets.map((f) => f.kind === "range"
              ? <RangeInputs key={f.key} label={f.label} value={filters[f.key] ?? []} low={f.low} high={f.high} onChange={(v) => onChange(f.key, v)} />
              : <Choice key={f.key} facet={f} picked={filters[f.key] ?? []} onChange={(v) => onChange(f.key, v)} />)}
          </div>
        </div>
      )}
      <div className="panel">
        <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
          <Lbl>Sources</Lbl>
          <button className="chipb" onClick={() => open("sources")}>Manage</button>
        </div>
        <div className="flex flex-col gap-1.5 px-3.5 py-2.5">
          {data.sources.map((s, i) => (
            <div key={`${s.provider}${i}`} className="text-[12px]">
              <div className="flex items-center gap-2">
                <span className={cn("dot", s.error ? "bg-bad" : "bg-ok")} />
                <span className="flex-1">{s.display_name}</span>
                <span className="mono text-[10px] text-ink3">{s.error ? "failed" : `${s.count.toLocaleString("en-US")} parts`}</span>
              </div>
              {s.error && <div className="mt-0.5 text-[11px] text-bad">{s.error}</div>}
            </div>
          ))}
          {data.providers_skipped.length > 0 && <span className="text-[11px] text-ink3">{data.providers_skipped.length} more need an API key</span>}
        </div>
      </div>
    </div>
  );
}
