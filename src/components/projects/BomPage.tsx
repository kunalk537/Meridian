"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lbl, Spinner } from "@/components/meridian";
import { ImportBom } from "@/components/projects/ImportBom";
import { api } from "@/lib/api-client";
import type { BomLine } from "@/lib/data/types";
import { fullBom, jlcBom, lineData, toBomLine } from "@/lib/domain/bom-csv";
import { useBom, useEnabledProviders, useProjects } from "@/lib/hooks/data";
import { useBomQuote } from "@/lib/hooks/useBomQuote";
import { useToast } from "@/lib/hooks/useToast";
import { cn, formatStock, formatUsd } from "@/lib/utils";

const GRID = { gridTemplateColumns: "100px 58px minmax(200px,1fr) 56px 74px 56px 78px 72px 136px" };

function download(name: string, body: Blob) {
  const url = URL.createObjectURL(body);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Text that saves on blur or Enter, and only when it changed. */
function Edit({ value, label, onSave, numeric, className }: { value: string; label: string; onSave: (v: string) => void; numeric?: boolean; className?: string }) {
  return (
    <input key={value} defaultValue={value} aria-label={label} inputMode={numeric ? "numeric" : undefined} className={cn("inp px-2 py-1 text-[12px]", className)}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={(e) => {
        const v = e.target.value.trim();
        if (v === value) return;
        if (numeric && !(parseInt(v, 10) > 0)) { e.target.value = value; return; }
        onSave(numeric ? String(parseInt(v, 10)) : v);
      }} />
  );
}

export function BomPage({ id }: { id: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const projects = useProjects();
  const { enabled } = useEnabledProviders();
  const bom = useBom(id);
  const project = projects.data?.find((p) => p.id === id);
  const lines = bom.data ?? [];
  const build = project?.build_qty ?? 1;
  const quote = useBomQuote(lines, build);
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [changing, setChanging] = useState<string | null>(null);

  if (projects.isLoading || bom.isLoading) return <div className="flex items-center gap-3 p-10 text-ink2" role="status"><Spinner /> Loading project…</div>;
  if (!project) {
    return <div className="p-16 text-center"><h1 className="h1">Project not found</h1><p className="text-ink2">It may have been deleted.</p><Link className="btn no-underline" href="/projects">All projects</Link></div>;
  }

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    try { await work(); } catch (e) { toast(e instanceof Error ? e.message : "That didn't work", "bad"); } finally { setBusy(null); }
  };
  const lookup = async (text: string, line?: BomLine) => {
    const lcsc = /^C\d+$/i.test(text);
    const d = line ? lineData(line) : {};
    const { matches: [m] } = await api.matchBom({
      build, providers: enabled,
      rows: [{ ref: line?.ref ?? "", qty: line?.qty_per_board ?? 1, value: d.value ?? "", footprint: d.footprint ?? "", mpn: lcsc ? "" : text, lcsc: lcsc ? text.toUpperCase() : "" }],
    });
    if (!m.part) throw new Error(m.reason);
    return toBomLine(m);
  };

  const suggested = lines.filter((l) => l.sourcing === "suggested").length;
  const unmatched = lines.length - quote.matched;
  const extended = lines.filter((l) => l.provider === "lcsc" && !lineData(l).basic).length;
  const file = project.name.replace(/[^\w.-]+/g, "_");
  const csv = (name: string, text: string) => download(name, new Blob(["\uFEFF" + text], { type: "text/csv" }));

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 pb-32 md:px-8">
      <Link href="/projects" className="text-[12px] text-ink3 no-underline hover:text-acc">← Projects</Link>
      <div className="mb-5 mt-2 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-[260px] flex-1">
          <Edit label="Project name" value={project.name} className="max-w-[520px] border-transparent bg-transparent px-0 text-[21px] font-semibold hover:border-line2" onSave={(name) => name && projects.update.mutate({ id, patch: { name } }, { onError: () => toast("Couldn't save the name", "bad") })} />
          {project.description && <p className="mb-0 mt-1 text-[13px] text-ink2">{project.description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[12px] text-ink2">Boards
            <Edit label="Boards to build" numeric value={String(build)} className="w-[80px]" onSave={(v) => projects.update.mutate({ id, patch: { build_qty: Number(v) } }, { onError: () => toast("Couldn't save the quantity", "bad") })} />
          </label>
          <button className="btn sm" onClick={() => setImporting(true)}>Import BOM</button>
          {lines.length > 0 && <>
            <button className="btn sm" onClick={() => csv(`${file}-jlcpcb-bom.csv`, jlcBom(lines))} title="Comment, Designator, Footprint, LCSC Part #">JLCPCB BOM</button>
            <button className="btn sm" onClick={() => csv(`${file}-bom.csv`, fullBom(lines, build, quote.quotes))}>Full CSV</button>
          </>}
        </div>
      </div>

      {lines.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-4">
          {[
            ["Parts cost for this build", quote.loading && !quote.quotes.size ? "…" : formatUsd(quote.build), quote.unpriced ? `${quote.unpriced} line${quote.unpriced === 1 ? "" : "s"} not priced` : "Includes minimum orders"],
            ["Per board", quote.loading && !quote.quotes.size ? "…" : formatUsd(quote.perBoard), `${build} board${build === 1 ? "" : "s"}`],
            ["Needs attention", String(unmatched + suggested + quote.short), [unmatched && `${unmatched} unmatched`, suggested && `${suggested} to confirm`, quote.short && `${quote.short} short on stock`].filter(Boolean).join(", ") || "Every line is sourced"],
            ["JLCPCB extended parts", String(extended), "Each usually adds a feeder fee"],
          ].map(([k, v, sub]) => (
            <div key={k} className="bg-panel px-4 py-3"><Lbl>{k}</Lbl><div className="mono mt-1 text-[18px] font-bold">{v}</div><div className="mt-0.5 text-[11.5px] text-ink3">{sub}</div></div>
          ))}
        </div>
      )}
      {quote.error && <div className="panel mb-4 flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px] text-bad">Live prices failed: {quote.error.message}<button className="btn sm" onClick={quote.refresh}>Try again</button></div>}

      <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = adding.trim(); if (t) void run("add", async () => { await bom.add.mutateAsync([await lookup(t)]); setAdding(""); }); }}>
        <input className="inp max-w-[360px] px-3 py-2 text-[12.5px]" aria-label="Add by part number or LCSC number" placeholder="Add by part number or LCSC number" value={adding} onChange={(e) => setAdding(e.target.value)} />
        <button className="btn" disabled={busy === "add"}>{busy === "add" ? "Finding…" : "Add"}</button>
      </form>

      {!lines.length ? (
        <div className="panel p-10 text-center">
          <p className="mt-0 text-[13.5px] text-ink2">This BOM is empty. Import one from KiCad, or add parts from any search result.</p>
          <div className="flex justify-center gap-2"><button className="btn pri" onClick={() => setImporting(true)}>Import BOM</button><Link className="btn no-underline" href="/search">Search parts</Link></div>
        </div>
      ) : (
        <div className="panel overflow-x-auto">
          <div className="min-w-[960px]">
            <div className="thead" style={GRID}>{["Reference", "Qty", "Part", "Need", "Unit", "Order", "Total", "Stock", ""].map((h, i) => <span key={i} className="thb cursor-default">{h}</span>)}</div>
            {lines.map((l) => {
              const q = quote.quotes.get(l.id);
              const d = lineData(l);
              const need = l.qty_per_board * build;
              const short = q?.stock != null && q.stock < need;
              const find = changing === l.id || !l.part_id;
              const save = (patch: Parameters<typeof bom.update.mutateAsync>[0]["patch"]) => run(l.id, () => bom.update.mutateAsync({ id: l.id, patch }));
              return (
                <div key={l.id} className="trow" style={GRID}>
                  <Edit label={`Reference for ${l.mpn}`} value={l.ref ?? ""} onSave={(ref) => save({ ref: ref || null })} />
                  <Edit label={`Quantity per board for ${l.mpn}`} numeric value={String(l.qty_per_board)} onSave={(v) => save({ qty_per_board: Number(v) })} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {l.part_id ? <Link className="mono text-[12.5px] font-semibold text-ink no-underline hover:text-acc" href={`/parts/${l.provider}/${encodeURIComponent(l.part_id)}`}>{l.mpn}</Link> : <span className="mono text-[12.5px] font-semibold">{l.mpn}</span>}
                      {l.sourcing === "suggested" && <span className="tag warn">Confirm</span>}
                      {!l.part_id && <span className="tag bad">Unmatched</span>}
                      {d.basic && <span className="tag mut">JLC basic</span>}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-ink3" title={l.description ?? ""}>{[d.value && d.value !== l.mpn ? d.value : "", d.manufacturer, d.package, l.description].filter(Boolean).join(" · ")}</div>
                    {l.sourcing !== "matched" && d.reason && <div className="mt-0.5 text-[11px] text-warn">{d.reason}</div>}
                    {q?.error && <div className="mt-0.5 text-[11px] text-bad">{q.error}</div>}
                    {find && (
                      <form className="mt-1.5 flex gap-1.5" onSubmit={(e) => {
                        e.preventDefault();
                        const t = String(new FormData(e.currentTarget).get("mpn") ?? "").trim();
                        if (t) void run(l.id, async () => { const { mpn, provider, part_id, description, sourcing, data } = await lookup(t, l); await bom.update.mutateAsync({ id: l.id, patch: { mpn, provider, part_id, description, sourcing, data } }); setChanging(null); });
                      }}>
                        <input name="mpn" className="inp max-w-[210px] px-2 py-1 text-[11.5px]" aria-label={`New part for ${l.ref ?? l.mpn}`} placeholder="Part or LCSC number" />
                        <button className="btn sm" disabled={busy === l.id}>{busy === l.id ? "Finding…" : "Match"}</button>
                      </form>
                    )}
                  </div>
                  <span className="mono text-[12px]">{need.toLocaleString("en-US")}</span>
                  <span className="mono text-[12px]">{l.part_id && !q && quote.loading ? "…" : formatUsd(q?.unit)}</span>
                  <span className={cn("mono text-[12px]", q?.order_qty && q.order_qty > need && "text-warn")} title={q?.order_qty && q.order_qty > need ? "Minimum order is above what you need" : undefined}>{q?.order_qty?.toLocaleString("en-US") ?? "—"}</span>
                  <span className="mono text-[12px] font-semibold">{q?.total == null ? "—" : formatUsd(q.total)}</span>
                  <span className={cn("mono text-[12px]", short && "font-semibold text-bad")}>{q?.stock == null ? "—" : formatStock(q.stock)}{short && <span className="block text-[10px] font-normal">short {(need - q!.stock!).toLocaleString("en-US")}</span>}</span>
                  <div className="flex justify-end gap-1.5">
                    {l.sourcing === "suggested" && <button className="btn sm on" onClick={() => save({ sourcing: "matched" })}>Confirm</button>}
                    {l.part_id && l.sourcing !== "suggested" && <button className="btn sm" onClick={() => setChanging(changing === l.id ? null : l.id)}>{changing === l.id ? "Cancel" : "Change"}</button>}
                    <button className="btn sm" aria-label={`Remove ${l.ref ?? l.mpn}`} onClick={() => run(l.id, () => bom.remove.mutateAsync(l.id))}>✕</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-8 flex justify-end">
        <button className="btn sm" onClick={() => { if (window.confirm(`Delete "${project.name}" and its BOM? This can't be undone.`)) void run("delete", async () => { await projects.remove.mutateAsync(id); router.push("/projects"); }); }}>Delete project</button>
      </div>
      <ImportBom open={importing} build={build} onClose={() => setImporting(false)} onAdd={(l) => bom.add.mutateAsync(l)} />
    </div>
  );
}
