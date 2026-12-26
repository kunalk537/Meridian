import { NextResponse } from "next/server";
import { z } from "zod";
import { quoteLines } from "@/lib/domain/bom";

export const runtime = "nodejs";
export const maxDuration = 60;

const body = z.object({
  lines: z.array(z.object({ provider: z.string(), part_id: z.string(), need: z.number().int().min(1) })).max(500),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  return NextResponse.json({ quotes: await quoteLines(parsed.data.lines) });
}
