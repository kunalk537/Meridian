"use client";

import Link from "next/link";
import { Lbl, Panel } from "@/components/meridian";
import { useProjects, useSavedParts } from "@/lib/hooks/data";
import { useAiSearches } from "@/lib/hooks/useAi";
import { useModals } from "@/lib/hooks/useModals";

function timeAgo(date: string): string {
  const min = Math.floor((Date.now() - new Date(date).getTime()) / 60_000);
  return min < 1 ? "now" : min < 60 ? `${min}m` : min < 1440 ? `${Math.floor(min / 60)}h` : `${Math.floor(min / 1440)}d`;
}

function List({ title, action, empty, rows }: { title: string; action?: React.ReactNode; empty: string; rows: { id: string; href: string; text: string; side: string }[] }) {
  return (
    <Panel>
      <div className="flex min-h-[40px] items-center justify-between border-b border-line px-3.5"><Lbl>{title}</Lbl>{action}</div>
      {!rows.length ? <p className="m-0 px-3.5 py-3 text-[12px] text-ink3">{empty}</p> : rows.slice(0, 8).map((r) => (
        <Link key={r.id} href={r.href} className="trow click px-3.5 py-[9px] no-underline" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
          <span className="truncate text-[12.5px] text-ink">{r.text}</span>
          <span className="mono text-[11px] text-ink3">{r.side}</span>
        </Link>
      ))}
    </Panel>
  );
}

export function HomePanels() {
  const { open } = useModals();
  const { data: searches = [] } = useAiSearches();
  const { data: saved = [] } = useSavedParts();
  const { data: projects = [] } = useProjects();
  return (
    <div className="grid items-start gap-3.5 md:grid-cols-3">
      <List title="Projects" action={<button className="chipb" onClick={() => open("new-project")}>New</button>} empty="Create a project to import a BOM and price a build."
        rows={projects.map((p) => ({ id: p.id, href: `/projects/${p.id}`, text: p.name, side: `${p.build_qty} board${p.build_qty === 1 ? "" : "s"}` }))} />
      <List title="Recent searches" empty="Your searches will show here." rows={searches.map((s) => ({ id: s.id, href: `/ask/${s.id}`, text: s.request, side: timeAgo(s.created_at) }))} />
      <List title="Saved parts" empty="Press Save on a part to keep it here." rows={saved.map((s) => ({ id: s.id, href: `/parts/${s.provider}/${encodeURIComponent(s.part_id)}`, text: s.mpn, side: s.manufacturer ?? "" }))} />
    </div>
  );
}
