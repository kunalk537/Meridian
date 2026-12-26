import { NextResponse } from "next/server";
import { z } from "zod";
import { matchBom } from "@/lib/domain/bom";

export const runtime = "nodejs";
export const maxDuration = 120;

const text = z.string().max(300).default("");
const body = z.object({
  build: z.number().int().min(1).max(1_000_000).default(1),
  providers: z.array(z.string()).nullish(),
  rows: z.array(z.object({ ref: z.string().max(4000).default(""), qty: z.number().int().min(1), value: text, footprint: text, mpn: text, lcsc: text })).min(1).max(300),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid BOM" }, { status: 400 });
  return NextResponse.json({ matches: await matchBom(parsed.data.rows, parsed.data.build, parsed.data.providers) });
}
