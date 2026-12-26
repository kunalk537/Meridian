"use server";

import { createClient, getUser } from "@/lib/supabase/server";
import { isLocalMode, LOCAL_USER, newId, now, readLocal, writeLocal } from "@/lib/local/store";
import type { SavedPart } from "./types";

export async function listSavedParts(): Promise<SavedPart[]> {
  if (isLocalMode()) return (await readLocal()).saved_parts;
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("saved_parts")
    .select("*")
    .order("created_at", { ascending: false });
  return (data as SavedPart[]) ?? [];
}

export async function savePart(input: {
  provider: string;
  part_id: string;
  mpn: string;
  manufacturer?: string | null;
  description?: string | null;
  data?: unknown;
}): Promise<SavedPart | null> {
  if (isLocalMode()) {
    return writeLocal((d) => {
      const row: SavedPart = {
        id: newId(), user_id: LOCAL_USER, created_at: now(), provider: input.provider, part_id: input.part_id, mpn: input.mpn,
        manufacturer: input.manufacturer ?? null, description: input.description ?? null, data: input.data ?? null,
      };
      d.saved_parts = [row, ...d.saved_parts.filter((p) => p.provider !== input.provider || p.part_id !== input.part_id)];
      return row;
    });
  }
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("saved_parts")
    .upsert(
      { ...input, user_id: user.id },
      { onConflict: "user_id,provider,part_id" },
    )
    .select("*")
    .single();
  return (data as SavedPart) ?? null;
}

export async function removeSavedPart(provider: string, partId: string): Promise<void> {
  if (isLocalMode()) return writeLocal((d) => void (d.saved_parts = d.saved_parts.filter((p) => p.provider !== provider || p.part_id !== partId)));
  const user = await getUser();
  if (!user) return;
  const supabase = await createClient();
  await supabase
    .from("saved_parts")
    .delete()
    .eq("user_id", user.id)
    .eq("provider", provider)
    .eq("part_id", partId);
}
