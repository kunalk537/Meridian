import { NextResponse } from "next/server";
import { findAlternates } from "@/lib/domain/alternates";
import { getProvider, ProviderError } from "@/lib/domain/providers/registry";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ provider: string; partId: string }> }) {
  const { provider, partId } = await params;
  try {
    const part = await getProvider(provider).fetchDetails(decodeURIComponent(partId));
    return NextResponse.json({ results: await findAlternates(part) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof ProviderError ? e.message : "Lookup failed" }, { status: 400 });
  }
}
