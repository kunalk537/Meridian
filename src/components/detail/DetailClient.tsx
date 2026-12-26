"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CopilotBar } from "@/components/copilot/CopilotBar";
import { Lbl, Panel, Spinner } from "@/components/meridian";
import { AddToBom } from "@/components/projects/AddToBom";
import { api } from "@/lib/api-client";
import type { ComponentDetails, ComponentResult } from "@/lib/domain/models";
import { priceAt, totalStock } from "@/lib/domain/rank";
import { specTable } from "@/lib/domain/specs";
import { useSavedParts } from "@/lib/hooks/data";
import { useCompare } from "@/lib/hooks/useCompare";
import { useToast } from "@/lib/hooks/useToast";
import { cn, formatStock, formatUsd } from "@/lib/utils";

export function DetailClient({ part }: { part: ComponentDetails }) {
  const { toast } = useToast();
  const compare = useCompare();
  const saved = useSavedParts();
  const [qty, setQty] = React.useState(1);
  const offer = part.offers[0];
  const id = { provider: offer.provider, part_id: offer.part_id };
  const isSaved = saved.data?.some((s) => s.provider === id.provider && s.part_id === id.part_id) ?? false;
  const comparing = compare.has(id.part_id);
  const stock = totalStock(part.offers);
  const at = priceAt(part.offers, qty);
  const specs = specTable(part);

  async function toggleSaved() {
    try {
      if (isSaved) await saved.remove.mutateAsync({ provider: id.provider, partId: id.part_id });
      else await saved.save.mutateAsync({ ...id, mpn: part.mpn, manufacturer: part.manufacturer ?? null, description: part.description ?? null });
      toast(isSaved ? "Removed from saved parts" : "Saved", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the part", "bad");
    }
  }

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 pb-32 md:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[12px] text-ink3">{[part.manufacturer ?? "Maker not listed", part.category].filter(Boolean).join(" · ")}</div>
          <h1 className="m-0 mt-1 break-words text-[30px] font-bold leading-tight tracking-[-0.02em]">{part.mpn}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className={`tag ${stock > 0 ? "ok" : "bad"}`}>{stock > 0 ? `${stock.toLocaleString("en-US")} in stock` : "Out of stock"}</span>
            {part.package && <span className="tag mut">{part.package}</span>}
            {part.basic && <span className="tag mut" title="No extra feeder fee at JLCPCB assembly">JLC basic</span>}
            {part.lifecycle_status && <span className="tag mut">{part.lifecycle_status}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(part.mpn); toast("Part number copied", "ok"); }}>Copy MPN</button>
          <button className={cn("btn sm", isSaved && "on")} aria-pressed={isSaved} onClick={toggleSaved}>{isSaved ? "Saved" : "Save"}</button>
          <button className={cn("btn sm", comparing && "on", !comparing && compare.full && "dis")} aria-pressed={comparing} disabled={!comparing && compare.full}
            onClick={() => compare.toggle({ ...id, mpn: part.mpn })}>{comparing ? "Comparing" : "Compare"}</button>
          <AddToBom part={part} />
          {part.datasheet_url && <a className="btn sm pri no-underline" href={part.datasheet_url} target="_blank" rel="noopener noreferrer">Datasheet</a>}
        </div>
      </div>
      {part.description && specs.length < 6 && <p className="mb-0 mt-4 max-w-[90ch] text-[13.5px] leading-relaxed text-ink2">{part.description}</p>}

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel>
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <Lbl>Specifications ({specs.length})</Lbl>
              {specs.length > 0 && <button className="chipb" onClick={async () => { await navigator.clipboard.writeText([`${part.mpn}\t${part.manufacturer ?? ""}`, ...specs.map((s) => `${s.label}\t${s.text}`)].join("\n")); toast("Specs copied", "ok"); }}>Copy</button>}
            </div>
            <div className="grid gap-x-8 px-4 py-2 md:grid-cols-2">
              {specs.map((s) => (
                <div key={s.label} className="kv">
                  <span className="k">{s.label}</span>
                  <span className={cn("v", s.inferred && "underline decoration-dotted underline-offset-4")} title={s.inferred ? "Read from an unlabelled description; confirm in the datasheet" : undefined}>{s.text}</span>
                </div>
              ))}
            </div>
            {!specs.length && <p className="m-0 px-4 pb-4 text-[12.5px] text-ink3">This listing states no specifications. Use the datasheet.</p>}
            {specs.some((s) => s.inferred) && <p className="m-0 border-t border-line px-4 py-2.5 text-[11.5px] text-ink3">Dotted values were read from an unlabelled description. Confirm them in the datasheet.</p>}
          </Panel>
          <Alternates part={part} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel>
            <div className="flex items-end justify-between gap-4 border-b border-line p-4">
              <div>
                <Lbl>Unit price</Lbl>
                <div className="mono mt-1 text-[24px] font-bold">{formatUsd(at?.unit)}</div>
                {at && <div className="text-[11.5px] text-ink3">{formatUsd(at.unit * at.order_qty)} for {at.order_qty.toLocaleString("en-US")}{at.order_qty > qty ? " (minimum order)" : ""}</div>}
              </div>
              <label className="w-[110px]">
                <Lbl className="mb-1.5 block">Quantity</Lbl>
                <input className="inp px-2.5 py-2" inputMode="numeric" value={qty || ""} onChange={(e) => setQty(Math.min(1e7, parseInt(e.target.value, 10) || 0))} />
              </label>
            </div>
            {part.offers.map((o) => (
              <div key={`${o.provider}:${o.part_id}:${o.seller ?? ""}`} className="border-b border-line p-4 last:border-b-0">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold uppercase">{o.seller ?? o.provider} <span className="mono text-[11px] font-normal text-ink3">{o.part_id}</span></span>
                  {o.product_url && <a className="btn sm no-underline" href={o.product_url} target="_blank" rel="noopener noreferrer">View listing</a>}
                </div>
                {o.as_of && <p className="mb-1 mt-0 text-[11.5px] text-warn">Live price unavailable. This one is from {new Date(o.as_of).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.</p>}
                <div className="kv"><span className="k">Stock</span><span className="v">{(o.stock ?? 0).toLocaleString("en-US")}</span></div>
                {o.price_breaks.map((b) => {
                  const active = at?.offer === o && at.unit === b.unit_price;
                  return <div key={b.quantity} className="kv"><span className={cn("k", active && "text-acc")}>{b.quantity.toLocaleString("en-US")}+</span><span className={cn("v", active && "text-acc")}>{formatUsd(b.unit_price)}</span></div>;
                })}
              </div>
            ))}
          </Panel>
          <Panel className="p-4">
            <Lbl>Find it elsewhere</Lbl>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {([["DigiKey", "https://www.digikey.com/en/products/result?keywords="], ["Mouser", "https://www.mouser.com/c/?q="], ["Octopart", "https://octopart.com/search?q="]] as const).map(([name, url]) => (
                <a key={name} className="btn sm no-underline" href={url + encodeURIComponent(part.mpn)} target="_blank" rel="noopener noreferrer">{name}</a>
              ))}
            </div>
          </Panel>
          <CopilotBar parts={[part]} request={part.mpn} qty={qty || 1} presets={["Summarise this part", "What should I check in the datasheet?"]} />
        </div>
      </div>
    </div>
  );
}

function Alternates({ part }: { part: ComponentResult }) {
  const { provider, part_id } = part.offers[0];
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["alternates", provider, part_id],
    queryFn: () => api.alternates(provider, part_id),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const list = data?.results ?? [];
  return (
    <Panel>
      <div className="border-b border-line px-4 py-2.5"><Lbl>Possible substitutes</Lbl></div>
      {isLoading ? <div className="flex items-center gap-3 p-4 text-[12.5px] text-ink2" role="status"><Spinner /> Checking live stock…</div>
        : isError ? <div className="flex items-center justify-between gap-3 p-4 text-[12.5px] text-ink2">Couldn&apos;t look up substitutes: {error.message}<button className="btn sm" onClick={() => refetch()}>Try again</button></div>
        : !list.length ? <p className="m-0 p-4 text-[12.5px] text-ink3">Not enough parsed specs to suggest substitutes safely.</p>
        : list.map((a) => {
          const o = a.offers[0];
          const diffs = a.match?.checks.filter((c) => c.status !== "pass") ?? [];
          return (
            <Link key={o.part_id} href={`/parts/${o.provider}/${encodeURIComponent(o.part_id)}`} className="trow click no-underline" style={{ gridTemplateColumns: "minmax(0,1fr) 80px 70px" }}>
              <span className="min-w-0">
                <span className="mono text-[12.5px] font-semibold text-ink">{a.mpn}</span>
                <span className="ml-2 text-[11.5px] text-ink3">{a.manufacturer}</span>
                <span className={cn("mt-0.5 block text-[11.5px]", diffs.length ? "text-warn" : "text-ok")}>
                  {diffs.length ? diffs.map((c) => (c.status === "fail" ? `${c.label} ${c.actual ?? "differs"} (wants ${c.want})` : `${c.label} not stated`)).join("; ") : "Same package, ratings at least as good"}
                </span>
              </span>
              <span className="mono text-[12px] text-ink">{formatUsd(priceAt(a.offers, 1)?.unit)}</span>
              <span className="mono text-[11px] text-ink2">{formatStock(totalStock(a.offers))}</span>
            </Link>
          );
        })}
      {list.length > 0 && <p className="m-0 px-4 py-2.5 text-[11.5px] text-ink3">Matched on listed specs only. Check the pinout before swapping.</p>}
    </Panel>
  );
}
