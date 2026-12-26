"use server";

import { createClient, getUser } from "@/lib/supabase/server";
import { isLocalMode, LOCAL_USER, readLocal, writeLocal } from "@/lib/local/store";
import type { ProviderPref } from "./types";

export async function listProviderPrefs(): Promise<ProviderPref[]> {
  if (isLocalMode()) return (await readLocal()).provider_prefs;
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("provider_prefs").select("*");
  return (data as ProviderPref[]) ?? [];
}

export async function setProviderPref(provider: string, enabled: boolean): Promise<void> {
  if (isLocalMode()) {
    return writeLocal((d) => {
      d.provider_prefs = [...d.provider_prefs.filter((p) => p.provider !== provider), { user_id: LOCAL_USER, provider, enabled }];
    });
  }
  const user = await getUser();
  if (!user) return;
  const supabase = await createClient();
  await supabase
    .from("provider_prefs")
    .upsert({ user_id: user.id, provider, enabled }, { onConflict: "user_id,provider" });
}
