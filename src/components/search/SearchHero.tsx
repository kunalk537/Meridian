"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/meridian";
import { useEnabledProviders } from "@/lib/hooks/data";
import { useModals } from "@/lib/hooks/useModals";

const EXAMPLES = ["24V to 5V regulator, 3A", "MOSFET Vds > 60V, Rds(on) under 5mΩ, logic level", "100nF 50V X7R 0603", "drop-in replacement for AMS1117-3.3", "charge a single cell LiPo from USB", "STM32F405RGT6"];

export function SearchHero() {
  const router = useRouter();
  const { open } = useModals();
  const { ready, enabled, providers, catalog } = useEnabledProviders();
  const [query, setQuery] = useState("");
  const go = (q: string) => q.trim() && router.push(`/results?q=${encodeURIComponent(q.trim())}`);
  const names = providers.filter((p) => enabled.includes(p.name)).map((p) => p.display_name);

  return (
    <section className="pb-6 pt-10">
      <h1 className="m-0 mb-5 text-[26px] font-semibold tracking-[-0.015em]">What part do you need?</h1>
      <form className="flex items-stretch gap-2" onSubmit={(e) => { e.preventDefault(); go(query); }}>
        <input autoFocus className="inp flex-1 py-3.5 text-sm" aria-label="Describe the part, or enter a part number" placeholder="Describe it, list your limits, or enter a part number" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button variant="pri" className="flex-none px-7">Search</Button>
      </form>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {EXAMPLES.map((s) => <button key={s} className="sug" onClick={() => go(s)}>{s}</button>)}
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
