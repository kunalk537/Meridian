import { strToU8, zipSync } from "fflate";
import { z } from "zod";
import { kicadLibrary } from "@/lib/domain/kicad";
import { getProvider } from "@/lib/domain/providers/registry";

export const runtime = "nodejs";
export const maxDuration = 120;

const body = z.object({ parts: z.array(z.object({ provider: z.string(), part_id: z.string() })).min(1).max(300) });

/** Same zip from a plain link, for MCP clients: ?parts=lcsc:C15742,lcsc:C14663 */
export function GET(req: Request) {
  const parts = (new URL(req.url).searchParams.get("parts") ?? "").split(",").filter(Boolean).map((p) => {
    const at = p.indexOf(":");
    return { provider: p.slice(0, at), part_id: p.slice(at + 1) };
  });
  return library({ parts });
}

/** One KiCad library covering a whole BOM. */
export async function POST(req: Request) {
  return library(await req.json().catch(() => null));
}

async function library(input: unknown) {
  const parsed = body.safeParse(input);
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const settled = await Promise.allSettled(parsed.data.parts.map(async (p) => getProvider(p.provider).fetchDetails(p.part_id)));
  const parts = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  const lib = await kicadLibrary(parts);
  if (!lib.included.length) {
    return Response.json({ error: lib.missing[0]?.reason ?? "None of these parts could be loaded." }, { status: 404 });
  }
  const zip = zipSync(Object.fromEntries(Object.entries(lib.files).map(([k, v]) => [k, strToU8(v)])));
  return new Response(new Uint8Array(zip), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="meridian-kicad.zip"',
      "x-included": String(lib.included.length),
      "x-missing": String(parsed.data.parts.length - lib.included.length),
    },
  });
}
