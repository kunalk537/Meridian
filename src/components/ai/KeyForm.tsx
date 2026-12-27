"use client";

import { useState } from "react";
import { Button, Seg } from "@/components/meridian";
import { saveAiKey, useAiKey, VENDOR, type Vendor } from "@/lib/ai/key";

/** Paste, check, change or remove the user's own API key. */
export function KeyForm() {
  const saved = useAiKey();
  const [vendor, setVendor] = useState<Vendor>("anthropic");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const v = VENDOR[vendor];

  if (saved) return (
    <div className="panel p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="tag ok">{VENDOR[saved.vendor].name} ready</span>
        <label className="flex items-center gap-2 text-[12.5px] text-ink2">Model
          <select className="inp w-auto px-2 py-1.5 text-[12px]" value={saved.model} onChange={(e) => saveAiKey({ ...saved, model: e.target.value })}>
            {saved.models.map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <span className="flex-1" />
        <button className="btn sm" onClick={() => saveAiKey(null)}>Remove key</button>
      </div>
      <p className="mb-0 mt-3 text-[12px] leading-relaxed text-ink3">{VENDOR[saved.vendor].company} bills searches to your key. Smaller models cost less.</p>
    </div>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const k = key.trim();
    if (!k || busy) return;
    if (!k.startsWith(v.prefix) || (vendor === "openai" && k.startsWith("sk-ant-"))) return setError(`That doesn't look like an ${v.company} key. They start with ${v.prefix}`);
    setBusy(true); setError("");
    try { saveAiKey(await (await import("@/lib/ai/vendors")).checkKey(vendor, k)); setKey(""); } catch (x) { setError(x instanceof Error ? x.message : "Couldn't check the key"); } finally { setBusy(false); }
  }

  return (
    <form className="panel p-4" onSubmit={submit}>
      <Seg value={vendor} onChange={(x) => { setVendor(x); setError(""); }} options={[{ value: "anthropic", label: "Claude" }, { value: "openai", label: "ChatGPT" }]} />
      <label className="mt-4 block text-[12.5px] text-ink2" htmlFor="ai-key">{v.company} API key. <a className="text-acc underline" href={v.keys} target="_blank" rel="noopener noreferrer">Get one</a></label>
      <div className="mt-2 flex gap-2">
        <input id="ai-key" type="password" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" className="inp min-w-0 flex-1" placeholder={`${v.prefix}…`} value={key} onChange={(e) => setKey(e.target.value)} />
        <Button variant="pri" className="flex-none" disabled={!key.trim() || busy}>{busy ? "Checking…" : "Use this key"}</Button>
      </div>
      {error && <p className="mb-0 mt-2.5 text-[12.5px] text-bad" role="alert">{error}</p>}
      <p className="mb-0 mt-3 text-[12px] leading-relaxed text-ink3">Stays in this browser and goes only to {v.company}, never to Meridian. {v.company} bills it separately from a {vendor === "anthropic" ? "Claude" : "ChatGPT"} subscription.</p>
    </form>
  );
}
