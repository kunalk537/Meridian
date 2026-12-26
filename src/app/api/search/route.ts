import { NextResponse } from "next/server";
import { z } from "zod";
import { search } from "@/lib/domain/coordinator";
import { ProviderError } from "@/lib/domain/providers/registry";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  keyword: z.string().trim().min(1).max(500),
  providers: z.array(z.string()).nullish(),
  manufacturer: z.string().nullish(),
  in_stock_only: z.boolean().default(false),
  max_results: z.number().int().min(1).max(300).default(40),
  relaxed: z.array(z.string()).default([]),
  filters: z.record(z.string().max(100), z.array(z.string().max(200)).max(60)).default({}),
  sort: z.object({ by: z.string().max(40), dir: z.enum(["asc", "desc"]) }).nullish(),
  qty: z.number().int().min(1).max(10_000_000).nullish(),
});

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const { providers, relaxed, qty, filters, sort, ...query } = parsed.data;
  try {
    return NextResponse.json(await search(query, { providers, relaxed, qty, filters, sort }));
  } catch (e) {
    if (e instanceof ProviderError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
