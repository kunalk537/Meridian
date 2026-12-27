"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/meridian";
import { useAiKey, VENDOR } from "@/lib/ai/key";
import { useAsk } from "@/lib/hooks/useAi";
import { useEnabledProviders } from "@/lib/hooks/data";
import { useModals } from "@/lib/hooks/useModals";

const EXAMPLES = ["Power a 3.3V sensor board from a 24V industrial supply", "Low-side switch for a 12V, 5A solenoid from an ESP32", "Charge a single-cell LiPo from USB-C", "Measure motor phase current up to 40A", "Drop-in replacement for AMS1117-3.3"];

export function SearchHero() {
  const ask = useAsk();
  const key = useAiKey();
  const { open } = useModals();
  const { ready, enabled, providers, catalog } = useEnabledProviders();
  const [query, setQuery] = useState("");
  const names = providers.filter((p) => enabled.includes(p.name)).map((p) => p.display_name);

  return (
    <section className="pb-6 pt-10">
      <h1 className="m-0 mb-5 text-[26px] font-semibold tracking-[-0.015em]">What are you building?</h1>
      <form onSubmit={(e) => { e.preventDefault(); ask(query); }}>
        <textarea autoFocus rows={3} maxLength={4000} className="inp w-full resize-y py-3 text-sm leading-relaxed" aria-label="Describe what you need" placeholder="Describe the job the part has to do. The AI asks if something important is missing." value={query}
          onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(query); } }} />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button variant="pri" className="px-7" disabled={!query.trim()}>Find parts</Button>
          {key && <button type="button" className="border-0 bg-transparent p-0 text-[12.5px] text-ink3 hover:text-acc" onClick={() => open("mcp")}>{VENDOR[key.vendor].name}, {key.model}</button>}
          <span className="flex-1" />
          {query.trim() && <Link className="text-[12.5px]" href={`/results?q=${encodeURIComponent(query.trim())}`}>Browse the parts list instead</Link>}
        </div>
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {EXAMPLES.map((s) => <button key={s} className="sug text-left" onClick={() => setQuery(s)}>{s}</button>)}
      </div>
      {catalog?.state === "ready" && enabled.includes("lcsc") && (
        <p className="mb-0 mt-5 text-[12.5px] text-ink2">{catalog.parts.toLocaleString("en-US")} in-stock parts with full specs, updated {new Date(catalog.as_of!).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.</p>
      )}
      {catalog?.state === "building" && (
        <p className="mb-0 mt-5 text-[12.5px] text-ink2" role="status">{catalog.error ? "The parts catalogue couldn't be downloaded yet. Searches use live lookups until it can." : `Building the parts catalogue, ${Math.round(catalog.progress * 100)}% done. You can search now; results get much richer once it's ready.`}</p>
      )}
      {ready && (
        <button className="mt-2 border-0 bg-transparent p-0 text-[12.5px] text-ink3 hover:text-acc" onClick={() => open("sources")}>
          {names.length ? `Searching ${names.join(", ")}` : "No sources are switched on"}. Manage sources
        </button>
      )}
    </section>
  );
}
