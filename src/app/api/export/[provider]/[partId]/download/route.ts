import { buildExportZip } from "@/lib/domain/export";
import { ExportFormat } from "@/lib/domain/models";
import { ProviderError } from "@/lib/domain/providers/registry";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request, { params }: { params: Promise<{ provider: string; partId: string }> }) {
  const { provider, partId } = await params;
  const wanted = new URL(req.url).searchParams.get("fmt") ?? "kicad";
  const fmt = Object.values(ExportFormat).find((f) => f === wanted);
  if (!fmt) return new Response("Unknown format", { status: 400 });
  try {
    const result = await buildExportZip(provider, decodeURIComponent(partId), fmt);
    if ("error" in result) return new Response(result.error, { status: 404 });
    return new Response(new Uint8Array(result.zip), {
      headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${result.filename}"` },
    });
  } catch (e) {
    if (e instanceof ProviderError) return new Response(e.message, { status: 400 });
    throw e;
  }
}
