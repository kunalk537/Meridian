"use client";

import * as React from "react";
import { Lbl, Panel } from "@/components/meridian";
import { analyse } from "@/lib/domain/analyst";
import { SPEC_LABEL } from "@/lib/domain/categories";
import type { ComponentResult } from "@/lib/domain/models";
import { priceAt, totalStock } from "@/lib/domain/rank";
import { useModals } from "@/lib/hooks/useModals";
import { useToast } from "@/lib/hooks/useToast";
import { cn } from "@/lib/utils";

/** The parts on screen as a prompt the user can paste into their own assistant. */
function prompt(parts: ComponentResult[], request: string, qty: number): string {
  const rows = parts.slice(0, 15).map((p) => {
    const specs = Object.entries(p.norm ?? {}).map(([k, v]) => `${SPEC_LABEL[k] ?? k} ${v?.text}${v?.inferred ? " (unconfirmed)" : ""}`).join(", ");
    const at = priceAt(p.offers, qty);
    return `- ${p.mpn} (${p.manufacturer ?? "unknown maker"}, ${p.package ?? "package not stated"}): ${specs || p.description}; ${at ? `$${at.unit} each` : "no price"}, ${totalStock(p.offers)} in stock${p.datasheet_url ? `, ${p.datasheet_url}` : ""}`;
  });
  return `I'm choosing an electronic component${request ? ` for: ${request}` : ""}. Quantity ${qty}.\nThese are live listings from Meridian:\n${rows.join("\n")}\n\nWhich should I use and why? Say which specs I should confirm in the datasheet.`;
}

/** Answers computed from the listings, plus a hand-off to the user's own Claude or ChatGPT. */
export function CopilotBar({ parts, request = "", qty = 1, presets }: { parts: ComponentResult[]; request?: string; qty?: number; presets: string[] }) {
  const { open } = useModals();
  const { toast } = useToast();
  const [draft, setDraft] = React.useState("");
  const [answer, setAnswer] = React.useState<{ q: string; a: string } | null>(null);
  const ask = (q: string) => q.trim() && setAnswer({ q: q.trim(), a: analyse(q, parts, qty) });

  return (
    <Panel className="p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <Lbl>Ask about these parts</Lbl>
        <div className="flex flex-wrap gap-1.5">
          <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(prompt(parts, request, qty)); toast("Copied. Paste it into Claude or ChatGPT", "ok"); }}>Copy for Claude or ChatGPT</button>
          <button className="btn sm" onClick={() => open("mcp")}>Connect over MCP</button>
        </div>
      </div>
      <form className="flex items-stretch gap-2" onSubmit={(e) => { e.preventDefault(); ask(draft); setDraft(""); }}>
        <input className="inp flex-1 py-2 text-xs" aria-label="Ask about these parts" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Price, stock or a listed spec, e.g. lowest noise" />
        <button className={cn("btn flex-none", !draft.trim() && "dis")} disabled={!draft.trim()}>Ask</button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {presets.map((p) => <button key={p} className="sug px-2.5 py-1 text-[10.5px]" onClick={() => ask(p)}>{p}</button>)}
      </div>
      {answer && (
        <div aria-live="polite" className="mt-3 border-t border-line pt-3 text-[13px] leading-relaxed">
          <div className="mb-1 text-[11.5px] text-ink3">{answer.q}</div>{answer.a}
        </div>
      )}
    </Panel>
  );
}
