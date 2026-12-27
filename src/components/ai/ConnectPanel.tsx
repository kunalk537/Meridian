"use client";

import { Lbl } from "@/components/meridian";
import { useMcpStatus } from "@/lib/hooks/useAi";
import { KeyForm } from "./KeyForm";
import { McpSteps } from "./McpSteps";

/** The two ways to bring your own AI. Used by the settings dialog and the locked search page. */
export function ConnectPanel() {
  const { data: mcp } = useMcpStatus(true);
  return (
    <div className="flex flex-col gap-7">
      <section>
        <Lbl className="mb-2.5 block">Search here with your API key</Lbl>
        <KeyForm />
      </section>
      <section>
        <div className="mb-1.5 flex flex-wrap items-center gap-2"><Lbl>Or use Meridian from your own assistant (MCP)</Lbl>{mcp?.connected && <span className="tag ok">{mcp.client} connected</span>}</div>
        <p className="mb-3 mt-0 text-[12.5px] leading-relaxed text-ink2">Ask for parts in Claude, ChatGPT, Claude Code or Cursor, on the plan you already have. It searches Meridian and can edit your BOMs.</p>
        <McpSteps />
      </section>
    </div>
  );
}
