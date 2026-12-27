import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { runTool } from "@/lib/ai/tools";
import { ProviderError } from "@/lib/domain/providers/registry";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Part lookups for the AI on the search page. The user's API key is never sent here. */
export async function POST(req: Request) {
  try {
    const { name, args } = await req.json();
    return NextResponse.json(await runTool(String(name), args ?? {}));
  } catch (e) {
    // The model reads these and corrects itself.
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, { status: 400 });
    if (e instanceof ProviderError || e instanceof SyntaxError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("AI lookup failed:", e);
    return NextResponse.json({ error: "The parts lookup failed" }, { status: 500 });
  }
}
