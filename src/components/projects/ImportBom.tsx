"use client";

import { useState } from "react";
import { Modal, Spinner } from "@/components/meridian";
import { api } from "@/lib/api-client";
import type { NewBomLine } from "@/lib/data/bom";
import { type BomRow, readBom, toBomLine } from "@/lib/domain/bom-csv";
import { useEnabledProviders } from "@/lib/hooks/data";

export function ImportBom({ open, build, onClose, onAdd }: { open: boolean; build: number; onClose: () => void; onAdd: (lines: NewBomLine[]) => Promise<unknown> }) {
  const { enabled } = useEnabledProviders();
  const [rows, setRows] = useState<BomRow[]>([]);
  const [note, setNote] = useState("");
  const [done, setDone] = useState<number | null>(null);

  function read(text: string) {
    const r = readBom(text);
    setRows(r.rows.slice(0, 300));
    setNote(r.error ?? [`${r.rows.length} lines found`, r.skipped ? `${r.skipped} skipped (do-not-populate, mechanical or blank)` : "", r.rows.length > 300 ? "only the first 300 will be imported" : ""].filter(Boolean).join(", ") + ".");
  }

  async function run() {
    setDone(0);
    try {
      // Small batches keep the progress honest and each request short.
      for (let i = 0; i < rows.length; i += 8) {
        const { matches } = await api.matchBom({ rows: rows.slice(i, i + 8), build, providers: enabled });
        await onAdd(matches.map(toBomLine));
        setDone(Math.min(i + 8, rows.length));
      }
      setRows([]);
      setNote("");
      onClose();
    } catch (e) {
      setNote(`Import stopped: ${e instanceof Error ? e.message : e}. Lines already matched were kept.`);
    } finally {
      setDone(null);
    }
  }

  return (
    <Modal open={open} onClose={() => done === null && onClose()} title="Import a BOM" className="max-w-[620px]">
      <p className="mt-0 text-[13px] leading-relaxed text-ink2">
        Use the CSV from KiCad (Tools, Generate Bill of Materials), a JLCPCB BOM, or a spreadsheet with a Reference or MPN column.
        LCSC and part numbers are matched exactly. Resistors, capacitors and inductors without one are matched by value and size for you to confirm.
      </p>
      <input type="file" accept=".csv,.tsv,.txt,text/csv" aria-label="BOM file" className="mb-3 block w-full text-[12.5px]" disabled={done !== null}
        onChange={async (e) => { const f = e.target.files?.[0]; if (f) read(await f.text()); }} />
      <textarea className="inp h-[130px] text-[12px]" aria-label="Or paste CSV" placeholder="Or paste CSV here" disabled={done !== null} onChange={(e) => (e.target.value.trim() ? read(e.target.value) : (setRows([]), setNote("")))} />
      {note && <p className="mb-0 mt-3 text-[12.5px] text-ink2" role="status">{note}</p>}
      <div className="mt-4 flex items-center justify-end gap-3">
        {done !== null && <span className="flex items-center gap-2 text-[12.5px] text-ink2" role="status"><Spinner /> Matched {done} of {rows.length}</span>}
        <button className={`btn pri ${!rows.length || done !== null ? "dis" : ""}`} disabled={!rows.length || done !== null} onClick={run}>Match {rows.length || ""} lines</button>
      </div>
    </Modal>
  );
}
