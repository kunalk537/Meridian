"use client";

import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAiKey } from "@/lib/ai/key";
import { getMcpStatus, listAiSearches, startAiSearch } from "@/lib/data/ai";
import { useModals } from "@/lib/hooks/useModals";
import { useToast } from "@/lib/hooks/useToast";

/** Polled while the connect screen is open, so it notices a new connection by itself. */
export function useMcpStatus(poll = false) {
  return useQuery({ queryKey: ["mcp-status"], queryFn: () => getMcpStatus(), staleTime: 30_000, refetchOnWindowFocus: true, refetchInterval: (q) => (poll && !q.state.data?.connected ? 5000 : false) });
}

export function useAiSearches() {
  return useQuery({ queryKey: ["ai-searches"], queryFn: () => listAiSearches(), refetchOnWindowFocus: true });
}

/** Set when the user starts a search, so opening an old one never spends their credit. */
const START = "meridian.start";
export function takeStart(id: string): boolean {
  if (sessionStorage.getItem(START) !== id) return false;
  sessionStorage.removeItem(START);
  return true;
}

/** Starts an AI search and goes to its page. */
export function useAsk() {
  const router = useRouter();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { open } = useModals();
  const key = useAiKey();
  return async (request: string, context?: string) => {
    if (!request.trim()) return;
    if (!key) return open("mcp");
    const id = crypto.randomUUID();
    try {
      await startAiSearch({ id, request, context });
      sessionStorage.setItem(START, id);
      qc.invalidateQueries({ queryKey: ["ai-searches"] });
      router.push(`/ask/${id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't start the search", "bad");
    }
  };
}
