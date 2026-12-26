/**
 * Projects and BOMs for callers without a browser session (MCP). The user id
 * comes from the verified token. On Supabase this uses the service role, which
 * bypasses row-level security, so every query here must check ownership.
 */
import type { NewBomLine } from "@/lib/data/bom";
import * as bom from "@/lib/data/bom";
import * as projects from "@/lib/data/projects";
import type { BomLine, Project } from "@/lib/data/types";
import { isLocalMode, readLocal } from "@/lib/local/store";
import { createAdminClient } from "@/lib/supabase/admin";

function must<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

export async function listProjects(user: string) {
  const all = isLocalMode()
    ? await projects.listProjects()
    : (must(await createAdminClient().from("projects").select("*").eq("user_id", user).order("updated_at", { ascending: false })) as Project[]);
  return Promise.all(all.map(async (p) => ({ project_id: p.id, name: p.name, description: p.description, build_qty: p.build_qty, lines: (await getBom(user, p.id))?.lines.length ?? 0 })));
}

export async function createProject(user: string, input: { name: string; description?: string | null; build_qty?: number }): Promise<Project> {
  const p = isLocalMode()
    ? await projects.createProject(input)
    : (must(await createAdminClient().from("projects").insert({ ...input, user_id: user }).select("*").single()) as Project);
  if (!p) throw new Error("Couldn't create the project");
  return p;
}

export async function getBom(user: string, id: string): Promise<{ project: Project; lines: BomLine[] } | null> {
  if (isLocalMode()) {
    const project = await projects.getProject(id);
    return project && { project, lines: await bom.listBomLines(id) };
  }
  const db = createAdminClient();
  const project = must(await db.from("projects").select("*").eq("id", id).eq("user_id", user).maybeSingle()) as Project | null;
  if (!project) return null;
  return { project, lines: must(await db.from("bom_lines").select("*").eq("project_id", id).order("position")) as BomLine[] };
}

export async function addLines(user: string, projectId: string, lines: NewBomLine[]): Promise<BomLine[] | null> {
  const found = await getBom(user, projectId);
  if (!found) return null;
  if (!lines.length) return [];
  if (isLocalMode()) return bom.addBomLines(projectId, lines);
  const start = Math.max(-1, ...found.lines.map((l) => l.position)) + 1;
  return must(await createAdminClient().from("bom_lines").insert(lines.map((l, i) => ({ ...l, project_id: projectId, position: start + i }))).select("*")) as BomLine[];
}

async function owns(user: string, lineId: string): Promise<boolean> {
  if (isLocalMode()) return (await readLocal()).bom_lines.some((l) => l.id === lineId);
  const line = must(await createAdminClient().from("bom_lines").select("project_id").eq("id", lineId).maybeSingle()) as { project_id: string } | null;
  return Boolean(line && (await getBom(user, line.project_id)));
}

export async function updateLine(user: string, lineId: string, patch: Partial<BomLine>): Promise<BomLine | null> {
  if (!(await owns(user, lineId))) return null;
  if (isLocalMode()) return bom.updateBomLine(lineId, patch);
  return must(await createAdminClient().from("bom_lines").update(patch).eq("id", lineId).select("*").single()) as BomLine;
}

export async function removeLine(user: string, lineId: string): Promise<boolean> {
  if (!(await owns(user, lineId))) return false;
  if (isLocalMode()) await bom.removeBomLine(lineId);
  else must(await createAdminClient().from("bom_lines").delete().eq("id", lineId));
  return true;
}
