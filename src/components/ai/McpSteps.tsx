"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Seg } from "@/components/meridian";
import { getOrCreateMcpApiKey, regenerateMcpApiKey } from "@/lib/data/mcpKeys";
import { useToast } from "@/lib/hooks/useToast";

type Client = "claude" | "chatgpt" | "code" | "other";

function snippet(client: Client, endpoint: string, key: string): string {
  if (client === "code") return `claude mcp add --transport http meridian ${endpoint} --header "Authorization: Bearer ${key}"`;
  return JSON.stringify({ mcpServers: { meridian: { url: endpoint, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);
}

/** How to connect each assistant to Meridian's MCP server. */
export function McpSteps() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [client, setClient] = useState<Client>("claude");
  const [reveal, setReveal] = useState(false);
  const [origin, setOrigin] = useState("");
  const local = /\/\/(localhost|127\.|\[::1\])/.test(origin);
  useEffect(() => {
    setOrigin(window.location.origin);
    if (/^(localhost|127\.|\[::1\])/.test(window.location.hostname)) setClient("code");
  }, []);

  const needsKey = client === "code" || client === "other";
  const key = useQuery({ queryKey: ["mcp-key"], queryFn: () => getOrCreateMcpApiKey(), enabled: needsKey, staleTime: Infinity });
  const renew = useMutation({
    mutationFn: () => regenerateMcpApiKey(),
    onSuccess: (k) => { qc.setQueryData(["mcp-key"], k); toast("New key made. The old one no longer works", "ok"); },
    onError: () => toast("Couldn't replace the key", "bad"),
  });
  const endpoint = `${origin}/api/mcp`;
  const value = key.data ?? "";
  const copy = async (text: string, what: string) => { await navigator.clipboard.writeText(text); toast(`${what} copied`, "ok"); };
  const address = <span className="my-2 flex gap-2"><span className="code flex-1 break-all px-3 py-2">{endpoint}</span><button className="btn sm" onClick={() => copy(endpoint, "Address")}>Copy</button></span>;
  const list = "m-0 flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-ink2";

  return (
    <>
      <Seg className="mb-3 flex-wrap" value={client} onChange={setClient} options={[{ value: "claude", label: "Claude" }, { value: "chatgpt", label: "ChatGPT" }, { value: "code", label: "Claude Code" }, { value: "other", label: "Other" }]} />
      <div className="panel p-4">
        {!needsKey && local ? (
          <p className="m-0 text-[13px] leading-relaxed text-ink2">Claude and ChatGPT connect from their own servers, so they can&apos;t reach Meridian while it runs only on this computer. Use Claude Code here, or open the hosted Meridian.</p>
        ) : client === "claude" ? (
          <ol className={list}>
            <li>Open <a className="text-acc underline" href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer">Claude&apos;s connectors</a>, then choose Add and Add custom connector.</li>
            <li>Name it Meridian and paste this address. {address}</li>
            <li>Continue, keep OAuth as the sign-in method, and add it. Then connect it, press Allow when Meridian asks, and ask Claude for a part.</li>
          </ol>
        ) : client === "chatgpt" ? (
          <>
            <ol className={list}>
              <li>Open <a className="text-acc underline" href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer">ChatGPT&apos;s plugins</a>, press the plus button and choose Add custom MCP server.</li>
              <li>Name it Meridian, paste this address and choose OAuth. {address}</li>
              <li>Accept the notice, choose Create as a plugin, and press Allow when Meridian asks. In a chat, type @, pick Meridian and ask for a part.</li>
            </ol>
            <p className="mb-0 mt-3 text-[12px] leading-relaxed text-ink3">OpenAI lists this for Business, Enterprise and Edu workspaces, where an admin may need to allow it. Other plans may not show the option.</p>
          </>
        ) : key.isLoading ? <p className="m-0 text-[13px] text-ink2">Getting your key…</p>
          : !value ? <div className="flex items-center justify-between gap-3 text-[13px] text-ink2">{key.isError ? "Couldn't load your key." : "Sign in to get your key."}<button className="btn sm" onClick={() => key.refetch()}>Try again</button></div>
          : (
            <>
              <p className="mb-3 mt-0 text-[13px] text-ink2">{client === "code" ? "Run this in a terminal, then ask Claude Code for a part." : "Add this to your MCP client's settings (for Cursor, ~/.cursor/mcp.json), then ask it for a part."}</p>
              <pre className="code m-0 whitespace-pre-wrap break-all">{snippet(client, endpoint, reveal ? value : `${value.slice(0, 6)}••••••••`)}</pre>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn sm pri" onClick={() => copy(snippet(client, endpoint, value), "Setup with your key")}>Copy with key</button>
                <button className="btn sm" onClick={() => setReveal(!reveal)}>{reveal ? "Hide key" : "Show key"}</button>
                <button className="btn sm" disabled={renew.isPending} onClick={() => renew.mutate()}>Replace key</button>
              </div>
            </>
          )}
      </div>
    </>
  );
}
