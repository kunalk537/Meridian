/** Calls to Anthropic and OpenAI. Kept apart from key.ts so only pages that run the AI load the libraries. */
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { VENDOR, type AiKey, type Vendor } from "./key";

// Calling from the browser is deliberate: it is the user's own key, on their own machine.
export const anthropic = (key: string) => new Anthropic({ apiKey: key, authToken: null, dangerouslyAllowBrowser: true });
export const openai = (key: string) => new OpenAI({ apiKey: key, dangerouslyAllowBrowser: true });

const PREFERRED: Record<Vendor, string[]> = { anthropic: ["claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-6"], openai: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.1-terra"] };

/** Lists the models a key can use, which also proves the key works. */
export async function checkKey(vendor: Vendor, key: string): Promise<AiKey> {
  try {
    const ids: string[] = [];
    if (vendor === "anthropic") for await (const m of anthropic(key).models.list({ limit: 100 })) ids.push(m.id);
    else for await (const m of openai(key).models.list()) ids.push(m.id);
    // Only general text models that can use tools; dated copies are left out.
    const models = ids.filter((id) => (vendor === "anthropic" ? /^claude-/.test(id) : /^gpt-([5-9]|\d\d)/.test(id) && !/audio|realtime|image|transcribe|tts|search|codex|chat|-\d{4}-\d\d-\d\d$/.test(id)));
    if (!models.length) throw new Error("This key works, but it can't use any suitable model.");
    return { vendor, key, models, model: PREFERRED[vendor].find((m) => models.includes(m)) ?? models[0] };
  } catch (e) {
    throw new Error(explain(e, vendor));
  }
}

/** API errors in words the user can act on. Never includes the key. */
export function explain(e: unknown, vendor: Vendor): string {
  const { company } = VENDOR[vendor];
  if (!(e instanceof Anthropic.APIError || e instanceof OpenAI.APIError)) return e instanceof Error ? e.message : "Something went wrong";
  const text = `${e.message}`;
  if (/credit balance|insufficient_quota|billing/i.test(text)) return `Your ${company} account has no API credit left. Add some there, then try again.`;
  if (e.status === 401) return `${company} didn't accept this API key. Check that you copied all of it.`;
  if (e.status === 403) return `This key isn't allowed to do that. Check its permissions with ${company}.`;
  if (e.status === 404) return "This key can't use the chosen model. Pick another under AI settings.";
  if (e.status === 429) return `${company} is limiting how fast this key can be used. Wait a minute, then continue.`;
  if (e.status === undefined) return `Couldn't reach ${company}. Check your connection.`;
  if (e.status >= 500) return `${company} is having trouble right now. Try again shortly.`;
  return `${company} refused the request: ${text.slice(0, 300)}`;
}
