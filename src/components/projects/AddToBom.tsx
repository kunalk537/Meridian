"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { addBomLines } from "@/lib/data/bom";
import type { ComponentResult } from "@/lib/domain/models";
import { useProjects } from "@/lib/hooks/data";
import { useModals } from "@/lib/hooks/useModals";
import { useToast } from "@/lib/hooks/useToast";

export const bomLineFor = (p: ComponentResult) => ({
  mpn: p.mpn,
  provider: p.offers[0]?.provider ?? null,
  part_id: p.offers[0]?.part_id ?? null,
  description: p.description ?? null,
  sourcing: "matched",
  data: { manufacturer: p.manufacturer, package: p.package, basic: p.basic, datasheet_url: p.datasheet_url },
});

export function AddToBom({ part, label = "Add to BOM" }: { part: ComponentResult; label?: string }) {
  const { data: projects = [] } = useProjects();
  const { open: openModal } = useModals();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [at, setAt] = React.useState<{ top: number; right: number } | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!at) return;
    const away = (e: Event) => { if (e.type !== "mousedown" || !ref.current?.contains(e.target as Node)) setAt(null); };
    document.addEventListener("mousedown", away);
    document.addEventListener("scroll", away, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("scroll", away, true); };
  }, [at]);

  async function add(projectId: string, name: string) {
    setAt(null);
    try {
      await addBomLines(projectId, [bomLineFor(part)]);
      await qc.invalidateQueries({ queryKey: ["bom", projectId] });
      toast(`${part.mpn} added to ${name}`, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't add the part", "bad");
    }
  }

  return (
    <div ref={ref} onClick={(e) => e.stopPropagation()}>
      <button className="btn sm" aria-expanded={Boolean(at)} aria-label={`Add ${part.mpn} to a BOM`}
        onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(at ? null : { top: b.bottom + 4, right: window.innerWidth - b.right }); }}>
        {label}
      </button>
      {at && (
        <div className="panel fixed z-50 max-h-[260px] w-[230px] overflow-y-auto border-line2 p-1" style={at}>
          {projects.map((p) => (
            <button key={p.id} className="nv text-[12.5px]" onClick={() => add(p.id, p.name)}>{p.name}</button>
          ))}
          <button className="nv text-[12.5px] text-acc" onClick={() => { setAt(null); openModal("new-project"); }}>+ New project</button>
        </div>
      )}
    </div>
  );
}
