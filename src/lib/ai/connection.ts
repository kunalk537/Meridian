import { isLocalMode, now, writeLocal } from "@/lib/local/store";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/server";

const seenAt = new Map<string, number>();
/** Notes that this user's assistant is connected over MCP, at most once a minute. */
export async function markConnected(user: string, client: string) {
  const key = `${user}:${client}`;
  if (Date.now() - (seenAt.get(key) ?? 0) < 60_000) return;
  seenAt.set(key, Date.now());
  try {
    if (isLocalMode()) await writeLocal((d) => void (d.ai_connection = { client, last_seen_at: now() }));
    else must(await createAdminClient().from("ai_connections").upsert({ user_id: user, client: client.slice(0, 200), last_seen_at: now() }));
  } catch (e) {
    seenAt.delete(key);
    console.error("Couldn't record the assistant's connection:", e instanceof Error ? e.message : e);
  }
}
