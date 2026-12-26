"use client";

import Link from "next/link";
import { Button, Panel, Spinner } from "@/components/meridian";
import type { Project } from "@/lib/data/types";
import { useBom, useProjects } from "@/lib/hooks/data";
import { useBomQuote } from "@/lib/hooks/useBomQuote";
import { useModals } from "@/lib/hooks/useModals";
import { formatUsd } from "@/lib/utils";

const GRID = { gridTemplateColumns: "minmax(200px,2fr) 70px 70px 110px 110px minmax(130px,1fr)" };

function Row({ project }: { project: Project }) {
  const { data: lines = [], isLoading } = useBom(project.id);
  const q = useBomQuote(lines, project.build_qty);
  const wait = isLoading || (q.loading && !q.quotes.size);
  const open = lines.length - q.matched + lines.filter((l) => l.sourcing === "suggested").length + q.short;
  return (
    <Link href={`/projects/${project.id}`} className="trow click no-underline" style={GRID}>
      <span className="min-w-0"><span className="text-[13px] font-semibold text-ink">{project.name}</span>{project.description && <span className="block truncate text-[11.5px] text-ink3">{project.description}</span>}</span>
      <span className="mono text-[12px] text-ink">{project.build_qty}</span>
      <span className="mono text-[12px] text-ink">{isLoading ? "…" : lines.length}</span>
      <span className="mono text-[12px] text-ink">{wait ? "…" : lines.length ? formatUsd(q.perBoard) : "—"}</span>
      <span className="mono text-[12px] text-ink">{wait ? "…" : lines.length ? formatUsd(q.build) : "—"}</span>
      <span className={`text-[12px] ${open ? "text-warn" : "text-ink3"}`}>{wait ? "…" : !lines.length ? "Empty BOM" : open ? `${open} need attention` : "All sourced"}</span>
    </Link>
  );
}

export default function ProjectsPage() {
  const { data = [], isLoading } = useProjects();
  const { open } = useModals();
  return (
    <div className="mx-auto max-w-[1080px] px-4 pb-24 pt-8 md:px-8">
      <div className="mb-5 flex items-center justify-between gap-5">
        <h1 className="h1">Projects</h1>
        <Button variant="pri" onClick={() => open("new-project")}>New project</Button>
      </div>
      {isLoading ? <Panel className="flex items-center gap-3 p-8 text-ink2"><Spinner /> Loading projects…</Panel>
        : !data.length ? <Panel className="p-10 text-center text-[13.5px] text-ink2">Create a project, then import its BOM from KiCad to see live cost and stock for the whole build.</Panel>
        : (
          <Panel className="overflow-x-auto">
            <div className="min-w-[800px]">
              <div className="thead" style={GRID}>{["Project", "Boards", "Lines", "Per board", "Build cost", "Sourcing"].map((h) => <span key={h} className="thb cursor-default">{h}</span>)}</div>
              {data.map((p) => <Row key={p.id} project={p} />)}
            </div>
          </Panel>
        )}
    </div>
  );
}
