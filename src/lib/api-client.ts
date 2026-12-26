/**
 * Typed client for the Meridian REST API (app/api/*). The route handlers are
 * added by backend work units; these shapes are the contract they must satisfy.
 */
import type {
  ComponentDetails,
  ComponentResult,
  Offer,
} from "@/lib/domain/models";
import type { BomMatch, LineQuote } from "@/lib/domain/bom";
import type { BomRow } from "@/lib/domain/bom-csv";
import type { SearchResponse } from "@/lib/domain/coordinator";
import type { CatalogStatus } from "@/lib/catalog/sync";
import type { Filters, Sort } from "@/lib/catalog/search";

export type { SearchResponse } from "@/lib/domain/coordinator";

export interface SearchParams {
  keyword: string;
  providers?: string[];
  relaxed?: string[];
  qty?: number | null;
  max_results?: number;
  filters?: Filters;
  sort?: Sort | null;
}

export interface ProviderInfo {
  name: string;
  display_name: string;
  capabilities: string[];
  configured: boolean;
  how_to_enable?: string;
}

async function jsonFetch<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(input, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.error ?? body.detail ?? detail;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  search(params: SearchParams): Promise<SearchResponse> {
    return jsonFetch<SearchResponse>("/api/search", {
      method: "POST",
      body: JSON.stringify(params),
    });
  },
  providers(): Promise<{ providers: ProviderInfo[]; catalog: CatalogStatus }> {
    return jsonFetch("/api/providers");
  },
  part(provider: string, partId: string): Promise<ComponentDetails> {
    return jsonFetch(`/api/part/${provider}/${encodeURIComponent(partId)}`);
  },
  alternates(provider: string, partId: string): Promise<{ results: ComponentResult[] }> {
    return jsonFetch(`/api/alternates/${provider}/${encodeURIComponent(partId)}`);
  },
  matchBom(body: { rows: BomRow[]; build: number; providers?: string[] }): Promise<{ matches: BomMatch[] }> {
    return jsonFetch("/api/bom/match", { method: "POST", body: JSON.stringify(body) });
  },
  quoteBom(lines: { provider: string; part_id: string; need: number }[]): Promise<{ quotes: LineQuote[] }> {
    return jsonFetch("/api/bom/quote", { method: "POST", body: JSON.stringify({ lines }) });
  },
  pricing(provider: string, partId: string): Promise<Offer> {
    return jsonFetch(`/api/pricing/${provider}/${encodeURIComponent(partId)}`);
  },
  datasheet(
    provider: string,
    partId: string,
  ): Promise<{ part_id: string; provider: string; datasheet_url: string | null }> {
    return jsonFetch(`/api/datasheet/${provider}/${encodeURIComponent(partId)}`);
  },
};
