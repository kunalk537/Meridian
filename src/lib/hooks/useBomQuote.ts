"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { BomLine } from "@/lib/data/types";
import type { LineQuote } from "@/lib/domain/bom";

export interface BomTotals {
  quotes: Map<string, LineQuote>;
  loading: boolean;
  error: Error | null;
  /** Sum over priced lines, including minimum-order overage. */
  build: number;
  perBoard: number;
  matched: number;
  short: number;
  unpriced: number;
  refresh: () => void;
}

/** Live price and stock for every matched line, at the project's build quantity. */
export function useBomQuote(lines: BomLine[], build: number): BomTotals {
  const matched = lines.filter((l) => l.provider && l.part_id);
  const need = matched.map((l) => ({ provider: l.provider!, part_id: l.part_id!, need: Math.max(1, l.qty_per_board * build) }));
  const q = useQuery({
    queryKey: ["bom-quote", need],
    queryFn: () => api.quoteBom(need),
    enabled: need.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
  });
  const quotes = new Map<string, LineQuote>();
  // Placeholder data can belong to a different set of lines, so pair by part, not position.
  for (const l of matched) {
    const hit = q.data?.quotes.find((x) => x.part_id === l.part_id && x.provider === l.provider && (q.isPlaceholderData || x.need === l.qty_per_board * build));
    if (hit) quotes.set(l.id, hit);
  }
  const all = [...quotes.values()];
  const build$ = all.reduce((n, x) => n + (x.total ?? 0), 0);
  return {
    quotes, loading: q.isFetching, error: q.error, build: build$, perBoard: build ? build$ / build : 0,
    matched: matched.length,
    short: all.filter((x) => x.stock !== null && x.stock < x.need).length,
    unpriced: lines.length - all.filter((x) => x.total !== null).length,
    refresh: () => void q.refetch(),
  };
}
