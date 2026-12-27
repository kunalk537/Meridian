"use client";

import { useState } from "react";
import { Lbl, Panel } from "@/components/meridian";
import { SPEC_LABEL } from "@/lib/domain/categories";
import type { ComponentResult } from "@/lib/domain/models";
import { priceAt, totalStock } from "@/lib/domain/rank";
import { useAsk } from "@/lib/hooks/useAi";
import { cn } from "@/lib/utils";

/** The parts on screen, with the ids the assistant needs to look them up. */
function describe(parts: ComponentResult[], request: string, qty: number): string {
  const rows = parts.slice(0, 15).map((p) => {
    const specs = Object.entries(p.norm ?? {}).map(([k, v]) => `${SPEC_LABEL[k] ?? k} ${v?.text}${v?.inferred ? " (unconfirmed)" : ""}`).join(", ");
    const at = priceAt(p.offers, qty);
    return `- ${p.mpn} (provider ${p.offers[0]?.provider}, part_id ${p.offers[0]?.part_id}; ${p.manufacturer ?? "unknown maker"}, ${p.package ?? "package not stated"}): ${specs || p.description}; ${at ? `$${at.unit} each` : "no price"}, ${totalStock(p.offers)} in stock`;
  });
  return `${request ? `The user was looking at: ${request}\n` : ""}Quantity ${qty}. Parts on their screen:\n${rows.join("\n")}`.slice(0, 20_000);
}

/** Asks the user's own assistant about the parts on this page. */
export function AskAi({ parts, request = "", qty = 1, presets }: { parts: ComponentResult[]; request?: string; qty?: number; presets: string[] }) {
  const ask = useAsk();
  const [draft, setDraft] = useState("");
  const go = (q: string) => ask(q, describe(parts, request, qty));
  return (
    <Panel className="p-3">
      <Lbl className="mb-2 block">Ask the AI about {parts.length === 1 ? "this part" : "these parts"}</Lbl>
      <form className="flex items-stretch gap-2" onSubmit={(e) => { e.preventDefault(); go(draft); }}>
        <input className="inp min-w-0 flex-1 py-2 text-xs" aria-label="Question for the AI" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Say what you're building, or ask anything" />
        <button className={cn("btn flex-none", !draft.trim() && "dis")} disabled={!draft.trim()}>Ask</button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {presets.map((p) => <button key={p} className="sug px-2.5 py-1 text-[10.5px]" onClick={() => go(p)}>{p}</button>)}
      </div>
    </Panel>
  );
}
