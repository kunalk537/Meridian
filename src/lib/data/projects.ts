"use server";

import { createClient, getUser } from "@/lib/supabase/server";
import { isLocalMode, LOCAL_USER, newId, now, readLocal, writeLocal } from "@/lib/local/store";
import type { Project } from "./types";

export async function listProjects(): Promise<Project[]> {
  if (isLocalMode()) return (await readLocal()).projects.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("projects")
    .select("*")
    .order("updated_at", { ascending: false });
  return (data as Project[]) ?? [];
}

export async function getProject(id: string): Promise<Project | null> {
  if (isLocalMode()) return (await readLocal()).projects.find((p) => p.id === id) ?? null;
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("projects").select("*").eq("id", id).single();
  return (data as Project) ?? null;
}

export async function createProject(input: {
  name: string;
  description?: string | null;
  build_qty?: number;
}): Promise<Project | null> {
  if (isLocalMode()) {
    return writeLocal((d) => {
      const p: Project = {
        id: newId(), user_id: LOCAL_USER, name: input.name, rev: "A", status: "Active", description: input.description ?? null,
        link: null, build_qty: input.build_qty ?? 1, created_at: now(), updated_at: now(),
      };
      d.projects.push(p);
      return p;
    });
  }
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("projects")
    .insert({ ...input, user_id: user.id })
    .select("*")
    .single();
  return (data as Project) ?? null;
}

export async function updateProject(
  id: string,
  patch: Partial<Pick<Project, "name" | "rev" | "status" | "description" | "link" | "build_qty">>,
): Promise<Project | null> {
  if (isLocalMode()) {
    return writeLocal((d) => {
      const p = d.projects.find((x) => x.id === id);
      return p ? Object.assign(p, patch, { updated_at: now() }) : null;
    });
  }
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("projects")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  return (data as Project) ?? null;
}

export async function deleteProject(id: string): Promise<void> {
  if (isLocalMode()) {
    return writeLocal((d) => {
      d.projects = d.projects.filter((p) => p.id !== id);
      d.bom_lines = d.bom_lines.filter((l) => l.project_id !== id);
    });
  }
  const user = await getUser();
  if (!user) return;
  const supabase = await createClient();
  await supabase.from("projects").delete().eq("id", id);
}
