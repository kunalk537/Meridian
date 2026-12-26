"use server";

import { isLocalMode, newId, now, readLocal, writeLocal } from "@/lib/local/store";
import { createClient, getUser } from "@/lib/supabase/server";
import type { BomLine } from "./types";

export type NewBomLine = {
  ref?: string | null;
  qty_per_board?: number;
  mpn: string;
  provider?: string | null;
  part_id?: string | null;
  description?: string | null;
  unit_price?: number | null;
  sourcing?: string;
  data?: unknown;
};

export async function listBomLines(projectId: string): Promise<BomLine[]> {
  if (isLocalMode()) {
    return (await readLocal()).bom_lines.filter((l) => l.project_id === projectId).sort((a, b) => a.position - b.position);
  }
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("bom_lines").select("*").eq("project_id", projectId).order("position", { ascending: true });
  return (data as BomLine[]) ?? [];
}

export async function addBomLines(projectId: string, input: NewBomLine[]): Promise<BomLine[]> {
  if (!input.length) return [];
  if (isLocalMode()) {
    return writeLocal((d) => {
      const project = d.projects.find((p) => p.id === projectId);
      if (!project) throw new Error("Project not found");
      let position = Math.max(-1, ...d.bom_lines.filter((l) => l.project_id === projectId).map((l) => l.position));
      const rows = input.map((l): BomLine => ({
        id: newId(), project_id: projectId, created_at: now(), position: ++position,
        ref: l.ref ?? null, qty_per_board: l.qty_per_board ?? 1, mpn: l.mpn, provider: l.provider ?? null, part_id: l.part_id ?? null,
        description: l.description ?? null, unit_price: l.unit_price ?? null, sourcing: l.sourcing ?? "matched", data: l.data ?? null,
      }));
      d.bom_lines.push(...rows);
      project.updated_at = now();
      return rows;
    });
  }
  const user = await getUser();
  if (!user) throw new Error("Sign in to edit a BOM");
  const supabase = await createClient();
  const { data: last } = await supabase.from("bom_lines").select("position").eq("project_id", projectId).order("position", { ascending: false }).limit(1).maybeSingle();
  const start = ((last?.position as number | undefined) ?? -1) + 1;
  const { data, error } = await supabase
    .from("bom_lines")
    .insert(input.map((l, i) => ({ ...l, project_id: projectId, position: start + i })))
    .select("*");
  if (error) throw new Error(error.message);
  return (data as BomLine[]) ?? [];
}

export async function updateBomLine(
  id: string,
  patch: Partial<Omit<BomLine, "id" | "project_id" | "created_at">>,
): Promise<BomLine | null> {
  if (isLocalMode()) {
    return writeLocal((d) => {
      const l = d.bom_lines.find((x) => x.id === id);
      return l ? Object.assign(l, patch) : null;
    });
  }
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("bom_lines").update(patch).eq("id", id).select("*").single();
  return (data as BomLine) ?? null;
}

export async function removeBomLine(id: string): Promise<void> {
  if (isLocalMode()) return writeLocal((d) => void (d.bom_lines = d.bom_lines.filter((l) => l.id !== id)));
  const user = await getUser();
  if (!user) return;
  const supabase = await createClient();
  await supabase.from("bom_lines").delete().eq("id", id);
}
