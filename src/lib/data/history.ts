"use server";

import { createClient, getUser, must } from "@/lib/supabase/server";
import { isLocalMode, LOCAL_USER, newId, now, readLocal, writeLocal } from "@/lib/local/store";
import type { SearchHistoryRow } from "./types";

export async function listSearchHistory(limit = 20): Promise<SearchHistoryRow[]> {
  if (isLocalMode()) return (await readLocal()).search_history.slice(0, limit);
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  return must(await supabase.from("search_history").select("*").order("created_at", { ascending: false }).limit(limit)) as SearchHistoryRow[];
}

export async function recordSearch(input: {
  query: string;
  providers: string[];
  result_count: number;
}): Promise<void> {
  if (isLocalMode()) {
    return writeLocal((d) => {
      const rest = d.search_history.filter((h) => h.query !== input.query);
      d.search_history = [{ id: newId(), user_id: LOCAL_USER, created_at: now(), ...input }, ...rest].slice(0, 100);
    });
  }
  const user = await getUser();
  if (!user) return;
  const supabase = await createClient();
  // Repeating a search moves it to the top instead of listing it twice.
  must(await supabase.from("search_history").delete().eq("user_id", user.id).eq("query", input.query));
  must(await supabase.from("search_history").insert({ ...input, user_id: user.id }));
}

export async function clearSearchHistory(): Promise<void> {
  if (isLocalMode()) return writeLocal((d) => void (d.search_history = []));
  const user = await getUser();
  if (!user) return;
  const supabase = await createClient();
  must(await supabase.from("search_history").delete().eq("user_id", user.id));
}
