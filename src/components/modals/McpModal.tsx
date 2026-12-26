"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Modal, Seg } from "@/components/meridian";
import { getOrCreateMcpApiKey, regenerateMcpApiKey } from "@/lib/data/mcpKeys";
import { useModals } from "@/lib/hooks/useModals";
import { useToast } from "@/lib/hooks/useToast";

const TOOLS: [string, string][] = [
  ["search_components", "Ranked parts for a need, limits or a part number, with filters"],
  ["get_component_details", "Every listed spec, stock, price breaks and datasheet"],
  ["get_pricing, get_datasheet", "Just the price or just the datasheet link"],
  ["find_alternates", "In-stock substitutes and how each differs"],
  ["check_bom", "Match and price a BOM without saving it"],
  ["list_projects, create_project", "Your saved projects"],
  ["get_project_bom", "Live cost and shortages, or a JLCPCB or full CSV"],
  ["import_bom, add_to_bom, update_bom_line", "Build and edit a project's BOM"],
  ["list_providers, recent_searches", "Sources and history"],
];

type Client = "code" | "desktop" | "cursor" | "web";

function snippet(client: Client, endpoint: string, key: string): string {
  if (client === "code") return `claude mcp add --transport http meridian ${endpoint} --header "Authorization: Bearer ${key}"`;
  if (client === "cursor") return JSON.stringify({ mcpServers: { meridian: { url: endpoint, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);
  // Desktop's config file launches local commands, so mcp-remote bridges to HTTP.
  // The header value sits in env because Desktop on Windows splits args at spaces.
  return JSON.stringify({ mcpServers: { meridian: { command: "npx", args: ["-y", "mcp-remote", endpoint, "--header", "Authorization:${MERIDIAN_AUTH}"], env: { MERIDIAN_AUTH: `Bearer ${key}` } } } }, null, 2);
}

const HOW: Record<Exclude<Client, "web">, string> = {
  code: "Run this in a terminal, then ask Claude Code for a part.",
  desktop: "In Claude Desktop, open Settings, Developer, Edit Config, merge this in, and restart the app. It needs Node.js.",
  cursor: "Add this to ~/.cursor/mcp.json. Most other MCP clients take the same address and header.",
};

export function McpModal() {
  const { isOpen, close } = useModals();
  const { toast } = useToast();
  const qc = useQueryClient();
  const shown = isOpen("mcp");
  const [client, setClient] = useState<Client>("code");
  const [reveal, setReveal] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const key = useQuery({ queryKey: ["mcp-key"], queryFn: () => getOrCreateMcpApiKey(), enabled: shown, staleTime: Infinity });
  const renew = useMutation({
    mutationFn: () => regenerateMcpApiKey(),
    onSuccess: (k) => { qc.setQueryData(["mcp-key"], k); toast("New key made. The old one no longer works", "ok"); },
    onError: () => toast("Couldn't replace the key", "bad"),
  });

  const endpoint = `${origin}/api/mcp`;
  const local = /\/\/(localhost|127\.|\[::1\])/.test(origin);
  const value = key.data ?? "";
  const copy = async (text: string, what: string) => { await navigator.clipboard.writeText(text); toast(`${what} copied`, "ok"); };

  return (
    <Modal open={shown} onClose={close} className="max-w-[660px]" title="Connect your AI assistant">
      <p className="mb-4 mt-0 text-[13px] leading-relaxed text-ink2">
        Your own Claude or ChatGPT does the thinking on your existing plan, and Meridian gives it live parts, prices and your BOMs. No API credits are used.
      </p>
      <Seg className="mb-3 flex-wrap" value={client} onChange={setClient} options={[{ value: "code", label: "Claude Code" }, { value: "desktop", label: "Claude Desktop" }, { value: "cursor", label: "Cursor / other" }, { value: "web", label: "Claude.ai / ChatGPT" }]} />

      {client === "web" ? (
        <div className="panel p-4 text-[13px] leading-relaxed text-ink2">
          {local ? <p className="m-0">The web apps connect from their own servers, so they can&apos;t reach Meridian while it runs only on this computer. Deploy it, or put it behind an HTTPS tunnel, and open this window at that address. Until then, use <b>Copy for Claude or ChatGPT</b> on any result.</p> : (
            <><p className="mt-0">Add a custom connector in your assistant&apos;s settings with this address. Leave the OAuth fields blank, then sign in and approve.</p>
              <div className="flex gap-2"><span className="code flex-1 px-3 py-2">{endpoint}</span><button className="btn sm" onClick={() => copy(endpoint, "Address")}>Copy</button></div></>
          )}
        </div>
      ) : key.isLoading ? <div className="panel p-4 text-[13px] text-ink2">Getting your key…</div>
        : !value ? <div className="panel flex items-center justify-between gap-3 p-4 text-[13px] text-ink2">{key.isError ? "Couldn't load your key." : "Sign in to get your key."}<button className="btn sm" onClick={() => key.refetch()}>Try again</button></div>
        : (
          <div className="panel p-4">
            <p className="mb-3 mt-0 text-[13px] text-ink2">{HOW[client]}</p>
            <pre className="code m-0 whitespace-pre-wrap break-all">{snippet(client, endpoint, reveal ? value : `${value.slice(0, 6)}••••••••`)}</pre>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn sm pri" onClick={() => copy(snippet(client, endpoint, value), "Setup with your key")}>Copy with key</button>
              <button className="btn sm" onClick={() => setReveal(!reveal)}>{reveal ? "Hide key" : "Show key"}</button>
              <button className="btn sm" disabled={renew.isPending} onClick={() => renew.mutate()}>Replace key</button>
            </div>
          </div>
        )}

      <div className="panel mt-4">
        {TOOLS.map(([name, what]) => (
          <div key={name} className="trow gap-y-1 py-2 md:grid-cols-[250px_1fr]"><span className="mono text-[11.5px]">{name}</span><span className="text-[12.5px] text-ink2">{what}</span></div>
        ))}
      </div>
    </Modal>
  );
}
