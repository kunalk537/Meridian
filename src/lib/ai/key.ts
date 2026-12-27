"use client";

/**
 * The user's own API key. It is kept in this browser and sent only to Anthropic
 * or OpenAI, never to Meridian's server. Signing out removes it.
 */
import { useSyncExternalStore } from "react";

export type Vendor = "anthropic" | "openai";
export interface AiKey { vendor: Vendor; key: string; model: string; models: string[] }
export const VENDOR: Record<Vendor, { name: string; company: string; keys: string; prefix: string }> = {
  anthropic: { name: "Claude", company: "Anthropic", keys: "https://platform.claude.com/settings/keys", prefix: "sk-ant-" },
  openai: { name: "ChatGPT", company: "OpenAI", keys: "https://platform.openai.com/api-keys", prefix: "sk-" },
};

const SLOT = "meridian.ai-key";
const listeners = new Set<() => void>();
let raw: string | null = null, parsed: AiKey | null = null;

function read(): AiKey | null {
  const text = localStorage.getItem(SLOT);
  if (text !== raw) {
    raw = text;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  }
  return parsed;
}
export function saveAiKey(k: AiKey | null) {
  if (k) localStorage.setItem(SLOT, JSON.stringify(k));
  else localStorage.removeItem(SLOT);
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => { listeners.delete(l); window.removeEventListener("storage", l); };
}
/** undefined while the page is still loading, null when there is no key. */
export function useAiKey(): AiKey | null | undefined {
  return useSyncExternalStore<AiKey | null | undefined>(subscribe, read, () => undefined);
}
