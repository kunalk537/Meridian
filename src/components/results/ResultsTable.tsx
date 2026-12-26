"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { AddToBom } from "@/components/projects/AddToBom";
import { SPEC_LABEL, type SpecKey } from "@/lib/domain/categories";
import type { ComponentResult } from "@/lib/domain/models";
import { specTable } from "@/lib/domain/specs";
import { priceAt, totalStock } from "@/lib/domain/rank";
import { useCompare } from "@/lib/hooks/useCompare";
import { cn, formatStock, formatUsd } from "@/lib/utils";

export type SortKey = "fit" | "price" | "stock" | SpecKey;
const FIT = { meets: ["ok", "Meets all"], check: ["warn", "Check datasheet"], fails: ["bad", "Misses a limit"], listed: ["mut", "Listed"] } as const;

function Why({ part }: { part: ComponentResult }) {
  const m = part.match;
  if (!m) return null;
  const miss = m.checks.filter((c) => c.status === "fail").map((c) => `${c.label} ${c.actual && c.id !== "stock" ? `is ${c.actual}, need ${c.want}` : `isn't ${c.want}`}`);
  const open = m.checks.filter((c) => c.status === "unknown").map((c) => c.label);
  const text = [miss.join("; "), open.length ? `Not stated: ${open.join(", ")}` : "", ...m.notes].filter(Boolean).join(" · ");
  return text ? <div className={cn("mt-1 text-[11px] leading-snug", miss.length ? "text-bad" : "text-warn")}>{text}</div> : null;
}

/** Everything the listing states about a part. */
export function SpecGrid({ part }: { part: ComponentResult }) {
  const rows = specTable(part);
  return (
    <div className="border-b border-line bg-[var(--field)] px-4 py-2.5">
      {rows.length ? (
        <div className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => <div key={s.label} className="kv"><span className="k">{s.label}</span><span className={cn("v", s.inferred && "underline decoration-dotted underline-offset-4")}>{s.text}</span></div>)}
        </div>
      ) : <p className="m-0 text-[12px] text-ink3">This listing states no specs. Open the part for its datasheet.</p>}
    </div>
  );
}

export function ResultsTable({ results, columns, qty, sort, onSort, topId }: {
  results: ComponentResult[]; columns: SpecKey[]; qty: number;
  sort: { key: SortKey; dir: 1 | -1 }; onSort: (k: SortKey) => void; topId: string | null;
}) {
  const router = useRouter();
  const { has, toggle, full } = useCompare();
  const [open, setOpen] = useState<string | null>(null);
  const grid = { gridTemplateColumns: `minmax(216px,1.6fr) 62px 48px ${columns.map(() => "minmax(74px,1fr)").join(" ")} minmax(80px,1fr) 92px` };
  const Head = ({ k, children }: { k: SortKey; children: React.ReactNode }) => (
    <button className={cn("thb", sort.key === k && "on")} onClick={() => onSort(k)}>
      {children}{sort.key === k ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
    </button>
  );

  return (
    <div className="panel overflow-x-auto">
      <div style={{ minWidth: 540 + columns.length * 86 }}>
        <div className="thead" style={grid}>
          <Head k="fit">Part</Head>
          <Head k="price">@ {qty}</Head>
          <Head k="stock">Stock</Head>
          {columns.map((c) => <Head key={c} k={c}>{SPEC_LABEL[c]}</Head>)}
          <span className="thb cursor-default">Package</span>
          <span />
        </div>
        {results.map((r) => {
          const offer = r.offers[0];
          const at = priceAt(r.offers, qty);
          const stock = totalStock(r.offers);
          const [kind, label] = FIT[r.match?.fit ?? "listed"];
          const on = has(offer.part_id);
          const id = `${offer.provider}:${offer.part_id}`;
          const href = `/parts/${offer.provider}/${encodeURIComponent(offer.part_id)}`;
          return (
            <Fragment key={id}>
            <div className={cn("trow click", offer.part_id === topId && "best")} style={grid} onClick={() => router.push(href)}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={href} className="mono text-[13px] font-semibold text-ink no-underline hover:text-acc" onClick={(e) => { e.preventDefault(); e.stopPropagation(); router.push(href); }}>{r.mpn}</a>
                  {offer.part_id === topId && <span className="tag acc">Top pick</span>}
                  {r.match?.fit !== "listed" && <span className={`tag ${kind}`}>{label}</span>}
                  {r.basic && <span className="tag mut" title="No extra feeder fee at JLCPCB assembly">JLC basic</span>}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-ink3" title={r.description ?? ""}>
                  {[r.manufacturer ?? "Maker not listed", r.family || Object.keys(r.specifications ?? {}).length > 3 ? r.category : r.description].filter(Boolean).join(" · ")}
                </div>
                <Why part={r} />
                <button className="mt-1 border-0 bg-transparent p-0 text-[11px] text-acc hover:underline" aria-expanded={open === id} onClick={(e) => { e.stopPropagation(); setOpen(open === id ? null : id); }}>
                  {open === id ? "Hide specs" : "All specs"}
                </button>
              </div>
              <span className="mono text-[12.5px] font-semibold" title={at && at.order_qty > qty ? `Minimum order ${at.order_qty}` : undefined}>
                {at?.offer.approx && <span title="Older price. Open the part for the current one">~</span>}{formatUsd(at?.unit)}{at && at.order_qty > qty && <span className="block text-[9.5px] font-normal text-warn">min {at.order_qty}</span>}
              </span>
              <span className={cn("mono text-[11px]", stock < qty ? "text-bad" : stock < Math.max(qty * 2, 100) ? "text-warn" : "text-ink")}>{formatStock(stock)}</span>
              {columns.map((c) => {
                const s = r.norm?.[c];
                return (
                  <span key={c} className={cn("mono text-[11.5px]", s?.inferred && "underline decoration-dotted underline-offset-4", !s && "text-ink3")}
                    title={s?.inferred ? "Read from an unlabelled description; confirm in the datasheet" : undefined}>
                    {s?.text ?? "—"}
                  </span>
                );
              })}
              <span className="mono break-words text-[11px] text-ink2">{r.package ?? "—"}</span>
              <div className={cn("flex flex-col sm:sticky sm:right-0 items-stretch gap-1.5 self-stretch justify-center pl-2 [&_.btn]:w-full", offer.part_id === topId ? "bg-[color-mix(in_srgb,var(--acc)_12%,var(--panel))]" : "bg-panel")}>
                <button className={cn("btn sm", on && "on", !on && full && "dis")} disabled={!on && full} aria-pressed={on}
                  onClick={(e) => { e.stopPropagation(); toggle({ provider: offer.provider, part_id: offer.part_id, mpn: r.mpn }); }}>
                  {on ? "Added" : "Compare"}
                </button>
                <AddToBom part={r} label="BOM" />
              </div>
            </div>
            {open === id && <SpecGrid part={r} />}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
