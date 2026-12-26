"use client";

import { Modal } from "@/components/meridian";
import { useEnabledProviders, useProviderPrefs } from "@/lib/hooks/data";
import { useModals } from "@/lib/hooks/useModals";
import { useToast } from "@/lib/hooks/useToast";

const KIND: Record<string, string> = {
  digikey: "Distributor", mouser: "Distributor", lcsc: "Distributor", octopart: "Aggregator", oemsecrets: "Aggregator",
};

export function SourcesModal() {
  const { toast } = useToast();
  const { isOpen, close } = useModals();
  const { providers } = useEnabledProviders();
  const { data: prefs = [], set } = useProviderPrefs();
  return (
    <Modal open={isOpen("sources")} onClose={close} className="max-w-[560px]" title="Search sources">
      <p className="mb-3.5 mt-0 text-[12.5px] leading-relaxed text-ink2">Every search asks all switched-on sources at once. JLCPCB / LCSC needs no key. Others need your own key in <span className="mono">.env.local</span>, then a restart.</p>
      <div className="panel">
        {providers.map((p) => {
          const on = prefs.find((x) => x.provider === p.name)?.enabled ?? true;
          return (
            <div key={p.name} className="trow" style={{ gridTemplateColumns: "minmax(0,1fr) 100px 84px" }}>
              <span className="min-w-0">
                <span className="text-[12.5px] font-semibold">{p.display_name}</span>
                {!p.configured && <span className="mt-0.5 block break-words text-[11.5px] text-ink3">{p.how_to_enable}</span>}
              </span>
              <span className="text-[11.5px] text-ink3">{KIND[p.name] ?? "Provider"}</span>
              <span className="flex justify-end">
                {p.configured ? <button className={`btn sm ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={p.display_name} onClick={() => set.mutate({ provider: p.name, enabled: !on }, { onError: () => toast("Couldn't save that change", "bad") })}>{on ? "On" : "Off"}</button>
                  : <span className="text-[11.5px] text-ink3">Needs a key</span>}
              </span>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
