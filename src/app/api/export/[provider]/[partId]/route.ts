import { gatherAssets, FORMAT_LABELS } from "@/lib/domain/export";
import { type CadMatch, matchCad, NOTICE } from "@/lib/domain/kicad";
import { Capability, type ComponentDetails, ExportFormat } from "@/lib/domain/models";
import { getProvider, ProviderError } from "@/lib/domain/providers/registry";

export const runtime = "nodejs";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Browser-facing export picker listing only the tools with real files. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ provider: string; partId: string }> },
) {
  const { provider: providerName, partId } = await params;
  const id = decodeURIComponent(partId);

  let part: ComponentDetails;
  let cad: CadMatch;
  try {
    const p = getProvider(providerName);
    // CAD-only sources have files but no part data.
    part = p.capabilities.has(Capability.DETAILS) ? await p.fetchDetails(id) : { mpn: id, offers: [], specifications: {}, cad_assets: [] };
    cad = await matchCad(part);
  } catch (e) {
    if (e instanceof ProviderError) return new Response(e.message, { status: 404 });
    throw e;
  }
  const assets = await gatherAssets(providerName, id);
  const formats = Object.values(ExportFormat).filter((f) => (f === "kicad" && cad.available) || assets.some((a) => a.format === f));
  const buttons = formats
    .map((f) => `<a class="btn" href="/api/export/${esc(encodeURIComponent(providerName))}/${esc(encodeURIComponent(id))}/download?fmt=${f}">Download for ${esc(FORMAT_LABELS[f])}</a>`)
    .join("");
  const rows = [
    ["Symbol", cad.symbol ?? "Not in KiCad's library"],
    ["Footprint", cad.footprint ?? "No single standard footprint"],
    ["Package", part.package ?? "Not stated"],
  ].map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join("");

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Export ${esc(part.mpn)} — Meridian</title>
<style>
 body { font-family: system-ui, sans-serif; max-width: 720px; margin: 3rem auto; padding: 0 1rem; color: #e4e8ea; background:#0b0d0e; }
 h1 { font-size: 1.4rem; } .prov { color: #96a0a6; }
 .btn { display: inline-block; margin: .4rem .5rem .4rem 0; padding: .6rem 1.1rem; background: #3e6ff0; color: #fff; text-decoration: none; border-radius: 2px; }
 .btn:hover { background: #6591ff; }
 table { border-collapse: collapse; margin-top: 1rem; width: 100%; }
 td, th { border: 1px solid #2b3234; padding: .45rem .6rem; text-align: left; font-size: .9rem; }
 a { color:#6591ff; }
</style></head><body>
<h1>${esc(part.mpn)}</h1>
<p class="prov">${esc(part.manufacturer ?? part.description ?? "")}</p>
${buttons || "<p>No CAD files are available for this part.</p>"}
<table>${rows}</table>
<p class="prov">${esc(cad.note)}</p>
${part.datasheet_url ? `<p><a href="${esc(part.datasheet_url)}">Datasheet</a></p>` : ""}
<p class="prov" style="font-size:.8rem">${esc(NOTICE)}</p>
</body></html>`;

  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
