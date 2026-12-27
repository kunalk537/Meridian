/**
 * Single-user storage in .meridian/data.json, so saving, projects and MCP work
 * on your own machine with no account. Used only when Supabase isn't configured
 * and never on Vercel, where the disk is neither private nor durable.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BomLine, Project, ProviderPref, SavedPart, SearchHistoryRow } from "@/lib/data/types";
import type { AiEvent, AiSearch } from "@/lib/ai/thread";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export interface LocalData {
  projects: Project[];
  bom_lines: BomLine[];
  saved_parts: SavedPart[];
  search_history: SearchHistoryRow[];
  provider_prefs: ProviderPref[];
  mcp_key: string | null;
  ai_searches: AiSearch[];
  ai_events: AiEvent[];
  ai_connection: { client: string; last_seen_at: string } | null;
}

export const LOCAL_USER = "local";
const DIR = process.env.MERIDIAN_DATA_DIR || join(process.cwd(), ".meridian");
const FILE = join(DIR, "data.json");
const empty = (): LocalData => ({ projects: [], bom_lines: [], saved_parts: [], search_history: [], provider_prefs: [], mcp_key: null, ai_searches: [], ai_events: [], ai_connection: null });

export function isLocalMode(): boolean {
  return !isSupabaseConfigured() && !process.env.VERCEL;
}

export async function readLocal(): Promise<LocalData> {
  let text: string;
  try {
    text = await readFile(FILE, "utf8");
  } catch {
    return empty();
  }
  return { ...empty(), ...JSON.parse(text) }; // a corrupt file must surface, not be overwritten
}

let queue: Promise<unknown> = Promise.resolve();

/** Serialised read-modify-write with an atomic replace. */
export function writeLocal<T>(change: (d: LocalData) => T): Promise<T> {
  const run = queue.then(async () => {
    const data = await readLocal();
    const result = change(data);
    await mkdir(DIR, { recursive: true });
    const tmp = `${FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 1));
    await rename(tmp, FILE);
    return result;
  });
  queue = run.catch(() => undefined);
  return run;
}

export const newId = () => randomUUID();
export const now = () => new Date().toISOString();
export const newMcpKey = () => `mk_${randomBytes(24).toString("base64url")}`;
