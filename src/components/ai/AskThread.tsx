"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lbl, Panel, Spinner } from "@/components/meridian";
import { AddToBom } from "@/components/projects/AddToBom";
import { runSearch } from "@/lib/ai/agent";
import { useAiKey, VENDOR } from "@/lib/ai/key";
import { explain } from "@/lib/ai/vendors";
import { waitingForAi, type AiEvent, type AiThread, type NewEvent, type Pick } from "@/lib/ai/thread";
import { addAiEvent } from "@/lib/data/ai";
import { priceAt, totalStock } from "@/lib/domain/rank";
import { specTable } from "@/lib/domain/specs";
import { takeStart } from "@/lib/hooks/useAi";
import { useCompare } from "@/lib/hooks/useCompare";
import { useModals } from "@/lib/hooks/useModals";
import { cn, formatStock, formatUsd } from "@/lib/utils";

type QuestionEvent = Extract<AiEvent, { kind: "question" }>;
type PicksEvent = Extract<AiEvent, { kind: "picks" }>;

/** One AI search: its progress, questions, picks and follow-ups. The AI runs in this page. */
export function AskThread({ initial }: { initial: AiThread }) {
  const { search } = initial;
  const key = useAiKey();
  const { open } = useModals();
  const [events, setEvents] = useState(initial.events);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [unsaved, setUnsaved] = useState(false);
  const latest = useRef(initial.events);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const abort = useRef<AbortController | null>(null);

  // Shown at once and saved in order behind the scenes.
  const add = useCallback((event: NewEvent) => {
    latest.current = [...latest.current, { ...event, id: (latest.current.at(-1)?.id ?? 0) + 1, search_id: search.id, created_at: new Date().toISOString() }];
    setEvents(latest.current);
    saving.current = saving.current.then(() => addAiEvent(search.id, event)).catch(() => setUnsaved(true));
  }, [search.id]);

  const run = useCallback(async () => {
    if (!key || abort.current) return;
    const mine = new AbortController();
    abort.current = mine;
    setRunning(true); setError("");
    try {
      await runSearch(key, { search, events: latest.current }, (e) => { if (!mine.signal.aborted) add(e); }, mine.signal);
    } catch (e) {
      if (!mine.signal.aborted) setError(explain(e, key.vendor));
    } finally {
      if (abort.current === mine) { abort.current = null; setRunning(false); }
    }
  }, [key, search, add]);

  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => { if (takeStart(search.id)) run(); });
    return () => clearTimeout(t);
  }, [key, run, search.id]);
  // Leaving the page stops the spending.
  useEffect(() => () => { abort.current?.abort(); abort.current = null; }, []);

  const send = (e: NewEvent) => { add(e); run(); };
  const stop = () => { abort.current?.abort(); abort.current = null; setRunning(false); };
  const name = key ? VENDOR[key.vendor].name : "The AI";
  const waiting = waitingForAi(events);
  const last = events.at(-1);

  return (
    <div className="mx-auto max-w-[860px] px-4 py-8 pb-32 md:px-8">
      <Lbl>Your request</Lbl>
      <h1 className="m-0 mt-2 whitespace-pre-wrap break-words text-[21px] font-semibold leading-snug tracking-[-0.01em]">{search.request}</h1>
      {search.context && <p className="mb-0 mt-2 text-[12.5px] text-ink3">Asked about parts you were viewing.</p>}

      <div className="mt-6 flex flex-col gap-4">
        {events.map((e) => {
          if (e.kind === "step") return <div key={e.id} className="-my-1.5 flex items-start gap-2.5 text-[12.5px] leading-relaxed text-ink2"><span className="mt-[8px] h-1 w-1 flex-none rounded-full bg-ink3" style={{ marginInline: 4 }} /><span className="min-w-0 break-words">{e.body.text}</span></div>;
          if (e.kind === "question") return e === last ? <Questions key={e.id} event={e} name={name} disabled={!key} onSend={(answers) => send({ kind: "answer", body: { answers } })} /> : null;
          if (e.kind === "answer") return (
            <Panel key={e.id} className="px-4 py-3">
              {e.body.answers.map((a, i) => <div key={i} className="py-1 text-[13px] leading-relaxed"><span className="text-ink3">{a.question}</span><div className="whitespace-pre-wrap break-words font-semibold">{a.answer}</div></div>)}
            </Panel>
          );
          if (e.kind === "message") return <Panel key={e.id} className="px-4 py-3 text-[13px]"><span className="text-ink3">You</span><div className="whitespace-pre-wrap break-words font-semibold">{e.body.text}</div></Panel>;
          if (e.kind === "reply") return <p key={e.id} className="m-0 whitespace-pre-wrap break-words text-[14.5px] leading-relaxed">{e.body.text}</p>;
          return <Picks key={e.id} event={e} request={search.request} />;
        })}

        {running && (
          <div className="flex items-center gap-2.5 text-[12.5px] text-ink2" role="status">
            <Spinner /> {name} is {!events.length ? "reading your request" : last?.kind === "step" ? "working" : "thinking"}…
            <button className="btn sm ml-2" onClick={stop}>Stop</button>
          </div>
        )}
        {!running && waiting && key !== undefined && (
          <Panel className="flex flex-wrap items-center justify-between gap-3 p-4" role={error ? "alert" : undefined}>
            <span className={cn("min-w-0 flex-1 text-[13px] leading-relaxed", error ? "text-bad" : "text-ink2")}>{error || (key ? "This search isn't finished." : "Add your AI to continue this search.")}</span>
            <span className="flex gap-2">
              {error && key && <button className="btn sm" onClick={() => open("mcp")}>AI settings</button>}
              <button className="btn sm pri" onClick={() => (key ? run() : open("mcp"))}>{key ? "Continue" : "Add AI"}</button>
            </span>
          </Panel>
        )}
        {(last?.kind === "picks" || last?.kind === "reply") && <FollowUp disabled={!key} onSend={(text) => send({ kind: "message", body: { text } })} />}
        {key === null && !waiting && <p className="m-0 text-[12.5px] text-ink3"><button className="btn sm mr-2" onClick={() => open("mcp")}>Add AI</button>to reply.</p>}
        {unsaved && <p className="m-0 text-[12.5px] text-warn" role="alert">Some of this search couldn&apos;t be saved, so it may be missing if you reload.</p>}
      </div>
    </div>
  );
}

function Questions({ event, name, disabled, onSend }: { event: QuestionEvent; name: string; disabled: boolean; onSend: (a: { question: string; answer: string }[]) => void }) {
  const { intro, questions } = event.body;
  const [picked, setPicked] = useState<string[][]>(() => questions.map(() => []));
  const [typed, setTyped] = useState<string[]>(() => questions.map(() => ""));
  const answer = (i: number) => [...picked[i], typed[i].trim()].filter(Boolean).join("; ");
  const any = questions.some((_, i) => answer(i));
  const pick = (i: number, o: string) => setPicked((all) => all.map((p, j) => (j !== i ? p : p.includes(o) ? p.filter((x) => x !== o) : questions[i].multiple ? [...p, o] : [o])));
  return (
    <Panel corners className="p-5">
      <form onSubmit={(e) => { e.preventDefault(); if (any && !disabled) onSend(questions.map((q, i) => ({ question: q.question, answer: answer(i) || "Not sure. Use your judgement." }))); }}>
        <Lbl accent>{name} needs to know</Lbl>
        {intro && <p className="mb-0 mt-2 text-[13px] text-ink2">{intro}</p>}
        {questions.map((q, i) => (
          <fieldset key={i} className="m-0 mt-4 min-w-0 border-0 p-0">
            <legend className="p-0 text-[15px] font-semibold leading-snug">{q.question}</legend>
            {q.why && <p className="mb-0 mt-1 text-[12.5px] text-ink3">{q.why}</p>}
            <div className="mt-2.5 flex flex-wrap gap-2">
              {q.options.map((o) => <button key={o} type="button" aria-pressed={picked[i].includes(o)} className={cn("btn sm text-left whitespace-normal font-sans text-[12px] normal-case tracking-normal", picked[i].includes(o) && "on")} onClick={() => pick(i, o)}>{o}</button>)}
            </div>
            <input className="inp mt-2 w-full py-2 text-[12.5px]" aria-label={`Your answer: ${q.question}`} placeholder={q.options.length ? "Or type your own" : "Type your answer"} value={typed[i]} onChange={(e) => setTyped((t) => t.map((v, j) => (j === i ? e.target.value : v)))} />
          </fieldset>
        ))}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button className={cn("btn pri", (!any || disabled) && "dis")} disabled={!any || disabled}>Send</button>
          <button type="button" className="btn" disabled={disabled} onClick={() => onSend(questions.map((q) => ({ question: q.question, answer: "Not sure. Use your judgement." })))}>You decide</button>
        </div>
      </form>
    </Panel>
  );
}

function Picks({ event, request }: { event: PicksEvent; request: string }) {
  const router = useRouter();
  const compare = useCompare();
  const { summary, assumptions, picks, browse } = event.body;
  const compareAll = () => {
    compare.clear();
    for (const { part } of picks) compare.toggle({ provider: part.offers[0].provider, part_id: part.offers[0].part_id, mpn: part.mpn });
    router.push("/compare");
  };
  return (
    <section className="flex flex-col gap-3.5" aria-label="Recommended parts">
      <p className="m-0 mt-2 text-[15px] leading-relaxed">{summary}</p>
      {assumptions.length > 0 && <div className="text-[12.5px] leading-relaxed text-ink2"><span className="text-ink3">Assumed:</span> {assumptions.join("; ")}</div>}
      {picks.map((p, i) => <PickCard key={p.part.offers[0].part_id} pick={p} first={i === 0} />)}
      <div className="flex flex-wrap gap-2">
        {picks.length > 1 && <button className="btn sm" onClick={compareAll}>Compare side by side</button>}
        <Link className="btn sm no-underline" href={`/results?q=${encodeURIComponent(browse || request)}`}>Browse all matching parts</Link>
      </div>
    </section>
  );
}

function PickCard({ pick, first }: { pick: Pick; first: boolean }) {
  const { part, label, why, tradeoff, confirm } = pick;
  const offer = part.offers[0];
  const price = priceAt(part.offers, 1);
  const stock = totalStock(part.offers);
  // Electrical specs first; the full list is on the part's page.
  const all = specTable(part).filter((s) => !/^(length|width|height|features|function|jlcpcb)/i.test(s.label));
  const specs = [...all.filter((s) => s.key), ...all.filter((s) => !s.key)].slice(0, 8);
  return (
    <Panel corners={first} className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span className={cn("tag", first ? "acc" : "mut")}>{label}</span>
          <div className="mt-2"><Link className="mono break-words text-[17px] font-bold text-ink no-underline hover:text-acc" href={`/parts/${offer.provider}/${encodeURIComponent(offer.part_id)}`}>{part.mpn}</Link></div>
          <div className="mt-0.5 text-[12px] text-ink3">{[part.manufacturer, part.package].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="text-right">
          <div className="mono text-[16px] font-bold">{formatUsd(price?.unit)}</div>
          <div className={cn("text-[12px]", stock > 0 ? "text-ink2" : "text-bad")}>{stock > 0 ? `${formatStock(stock)} in stock` : "Out of stock"}</div>
          {price && price.order_qty > 1 && <div className="text-[11.5px] text-ink3">minimum {price.order_qty.toLocaleString("en-US")}</div>}
        </div>
      </div>
      <p className="mb-0 mt-3 text-[13.5px] leading-relaxed">{why}</p>
      {tradeoff && <p className="mb-0 mt-2 text-[13px] leading-relaxed text-ink2"><span className="font-semibold text-warn">Trade-off:</span> {tradeoff}</p>}
      {specs.length > 0 && <div className="mt-3 grid gap-x-8 border-t border-line pt-2 sm:grid-cols-2">{specs.map((s) => <div key={s.label} className="kv"><span className="k">{s.label}</span><span className="v">{s.text}</span></div>)}</div>}
      {confirm.length > 0 && <div className="mt-3 text-[12.5px] leading-relaxed text-ink2"><span className="font-semibold text-ink">Confirm in the datasheet</span><ul className="mb-0 mt-1 list-disc pl-5">{confirm.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      <div className="mt-3.5 flex flex-wrap gap-2">
        <AddToBom part={part} />
        {part.datasheet_url && <a className="btn sm no-underline" href={part.datasheet_url} target="_blank" rel="noopener noreferrer">Datasheet</a>}
      </div>
    </Panel>
  );
}

function FollowUp({ disabled, onSend }: { disabled: boolean; onSend: (m: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form className="mt-2 flex items-stretch gap-2 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !disabled) onSend(text.trim()); }}>
      <input className="inp min-w-0 flex-1" aria-label="Reply to the AI" maxLength={4000} placeholder="Ask a follow-up or change a requirement" value={text} onChange={(e) => setText(e.target.value)} />
      <button className={cn("btn pri flex-none", (!text.trim() || disabled) && "dis")} disabled={!text.trim() || disabled}>Send</button>
    </form>
  );
}
