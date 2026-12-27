"use client";

import { useAiKey } from "@/lib/ai/key";
import { useMcpStatus } from "@/lib/hooks/useAi";
import { ConnectPanel } from "./ConnectPanel";

/** Search needs the user's own AI: a key to search on this page, or either connection to browse. */
export function AiGate({ allowMcp = false, children }: { allowMcp?: boolean; children: React.ReactNode }) {
  const key = useAiKey();
  const mcp = useMcpStatus();
  if (key || (allowMcp && mcp.data?.connected)) return children;
  if (key === undefined || (allowMcp && mcp.isLoading)) return null;
  return (
    <div className="mx-auto max-w-[680px] px-4 py-12 md:px-8">
      <h1 className="m-0 text-[26px] font-semibold tracking-[-0.015em]">Add your AI to search</h1>
      <p className="mb-7 mt-3 text-[14px] leading-relaxed text-ink2">Say what you&apos;re building. Claude or ChatGPT asks about anything that would change the answer, searches live stock, and recommends parts with its reasons.</p>
      <ConnectPanel />
    </div>
  );
}
