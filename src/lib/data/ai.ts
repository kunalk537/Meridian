"use server";

import { isLocalMode, LOCAL_USER, now, readLocal, writeLocal } from "@/lib/local/store";
import { createClient, getUser, must } from "@/lib/supabase/server";
import type { AiEvent, AiSearch, AiThread, McpStatus, NewEvent } from "@/lib/ai/thread";

const LIVE_FOR = 60 * 86_400_000;

/** Whether an assistant has called Meridian over MCP recently enough to count as connected. */
export async function getMcpStatus(): Promise<McpStatus> {
  let row: { client: string; last_seen_at: string } | null;
  if (isLocalMode()) row = (await readLocal()).ai_connection;
  else {
    if (!(await getUser())) return { connected: false, client: null };
    row = must(await (await createClient()).from("ai_connections").select("client, last_seen_at").maybeSingle());
  }
  const connected = Boolean(row && Date.now() - new Date(row.last_seen_at).getTime() < LIVE_FOR);
  return { connected, client: connected ? row!.client : null };
}

export async function startAiSearch(input: { id: string; request: string; context?: string }): Promise<void> {
  const row = { id: input.id, request: input.request.trim().slice(0, 4000), context: input.context?.slice(0, 20_000) ?? null };
  if (!row.request) throw new Error("Describe the part first");
  if (isLocalMode()) return writeLocal((d) => {
    d.ai_searches = [{ ...row, user_id: LOCAL_USER, created_at: now() }, ...d.ai_searches].slice(0, 100);
    const kept = new Set(d.ai_searches.map((s) => s.id));
    d.ai_events = d.ai_events.filter((e) => kept.has(e.search_id));
  });
  const user = await getUser();
  if (!user) throw new Error("Sign in first");
  must(await (await createClient()).from("ai_searches").insert({ ...row, user_id: user.id }));
}

export async function listAiSearches(limit = 20): Promise<AiSearch[]> {
  if (isLocalMode()) return (await readLocal()).ai_searches.slice(0, limit);
  if (!(await getUser())) return [];
  return must(await (await createClient()).from("ai_searches").select("*").order("created_at", { ascending: false }).limit(limit)) as AiSearch[];
}

export async function getAiThread(id: string): Promise<AiThread | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  if (isLocalMode()) {
    const d = await readLocal();
    const search = d.ai_searches.find((s) => s.id === id);
    return search ? { search, events: d.ai_events.filter((e) => e.search_id === id) } : null;
  }
  const db = await createClient();
  const search = must(await db.from("ai_searches").select("*").eq("id", id).maybeSingle()) as AiSearch | null;
  return search && { search, events: must(await db.from("ai_events").select("*").eq("search_id", id).order("id")) as AiEvent[] };
}

export async function addAiEvent(searchId: string, { kind, body }: NewEvent): Promise<void> {
  if (isLocalMode()) return writeLocal((d) => {
    if (!d.ai_searches.some((s) => s.id === searchId)) throw new Error("Search not found");
    d.ai_events.push({ kind, body, id: (d.ai_events.at(-1)?.id ?? 0) + 1, search_id: searchId, created_at: now() } as AiEvent);
  });
  must(await (await createClient()).from("ai_events").insert({ search_id: searchId, kind, body }));
}
