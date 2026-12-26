/**
 * Shared data models.
 * Every source is mapped to these before anything is compared.
 */
import { z } from "zod";
import type { NormSpecs } from "./specs";
import type { ParsedQuery } from "./query";

export enum Capability {
  SEARCH = "search",
  DETAILS = "details",
  PRICING = "pricing",
  AVAILABILITY = "availability",
  DATASHEET = "datasheet",
  /** Unused: symbol and footprint support was dropped. */
  CAD_MODELS = "cad_models",
}

/** Unused: symbol and footprint support was dropped. */
export enum ExportFormat { KICAD = "kicad", ALTIUM = "altium", EASYEDA = "easyeda", FUSION360 = "fusion360" }
export interface CadAsset { kind: string; format: string; filename: string; url: string }

export const searchQuerySchema = z.object({
  keyword: z.string().min(1),
  manufacturer: z.string().nullish(),
  category: z.string().nullish(),
  in_stock_only: z.boolean().default(false),
  max_results: z.number().int().min(1).max(300).default(10),
});
export type SearchQuery = z.infer<typeof searchQuerySchema> & {
  /** Structured intent. Providers with parametric search use it; others use `keyword`. */
  parsed?: ParsedQuery;
};

export interface PriceBreak {
  quantity: number;
  unit_price: number;
  currency: string; // default "USD"
}

export interface Offer {
  provider: string;
  /** Provider-specific identifier, used for detail lookups */
  part_id: string;
  /** Set when the provider aggregates other sellers (e.g. Octopart) */
  seller?: string | null;
  product_url?: string | null;
  stock?: number | null;
  price_breaks: PriceBreak[];
  packaging?: string | null;
  /** Set when the source gave an older single price instead of current quantity tiers. */
  approx?: boolean;
  /** When a catalogue price and stock figure were published; absent when just checked. */
  as_of?: string;
}

export interface ComponentResult {
  mpn: string;
  manufacturer?: string | null;
  description?: string | null;
  category?: string | null;
  package?: string | null;
  datasheet_url?: string | null;
  image_url?: string | null;
  offers: Offer[];
  specifications?: Record<string, string>;
  /** Comparable numbers extracted from the specs/description. */
  norm?: NormSpecs;
  /** JLCPCB "basic" part: no extended-part feeder fee at assembly. */
  basic?: boolean;
  /** Part family id, when known. */
  family?: string;
  match?: PartMatch;
}

export interface PartMatch {
  /** meets: passes everything; check: something is unstated; listed: no constraints given */
  fit: "meets" | "check" | "fails" | "listed";
  checks: {
    id: string;
    label: string;
    want: string;
    status: "pass" | "fail" | "unknown";
    actual: string | null;
  }[];
  notes: string[];
}

export interface ComponentDetails extends ComponentResult {
  specifications: Record<string, string>;
  lifecycle_status?: string | null;
  cad_assets?: CadAsset[];
}

/**
 * Mirror of Pydantic's `.model_dump(exclude_none=True)` — recursively drops
 * keys whose value is null or undefined so JSON responses match the Python API.
 */
export function excludeNone<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => excludeNone(v)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || v === undefined) continue;
      out[k] = excludeNone(v);
    }
    return out as T;
  }
  return value;
}
