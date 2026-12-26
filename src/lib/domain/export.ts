/** CAD export: KiCad from its official libraries, plus whatever a CAD provider supplies. */
import { strToU8, zipSync } from "fflate";
import { kicadLibrary } from "./kicad";
import { type CadAsset, Capability, ExportFormat } from "./models";
import { getProvider, ProviderError } from "./providers/registry";

export const FORMAT_LABELS: Record<ExportFormat, string> = {
  [ExportFormat.KICAD]: "KiCad",
  [ExportFormat.ALTIUM]: "Altium Designer",
  [ExportFormat.EASYEDA]: "EasyEDA",
  [ExportFormat.FUSION360]: "Fusion 360",
};

/** Files the provider itself publishes. */
export async function gatherAssets(providerName: string, partId: string): Promise<CadAsset[]> {
  const provider = getProvider(providerName);
  if (!provider.capabilities.has(Capability.CAD_MODELS)) return [];
  try {
    return await provider.fetchModels(partId);
  } catch (e) {
    if (e instanceof ProviderError) return [];
    throw e;
  }
}

export async function buildExportZip(
  providerName: string,
  partId: string,
  fmt: ExportFormat,
): Promise<{ zip: Uint8Array; filename: string } | { error: string }> {
  const files: Record<string, Uint8Array> = {};
  let why = `${FORMAT_LABELS[fmt]} files aren't available from this source.`;
  let name = partId;

  if (fmt === ExportFormat.KICAD) {
    const provider = getProvider(providerName);
    if (provider.capabilities.has(Capability.DETAILS)) {
      const part = await provider.fetchDetails(partId);
      name = part.mpn;
      const lib = await kicadLibrary([part]);
      // A footprint without a symbol is still useful, and the README says so.
      if (Object.keys(lib.files).some((f) => f.endsWith(".kicad_sym") || f.endsWith(".kicad_mod")))
        for (const [k, v] of Object.entries(lib.files)) files[k] = strToU8(v);
      else why = lib.missing[0]?.reason ?? why;
    }
  }
  for (const a of (await gatherAssets(providerName, partId)).filter((x) => x.format === fmt || x.format === "universal")) {
    const resp = await fetch(a.url, { redirect: "follow", signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (resp?.ok && !resp.headers.get("content-type")?.includes("text/html"))
      files[`provider/${a.filename.replace(/[^\w.\-+]/g, "_")}`] = new Uint8Array(await resp.arrayBuffer());
  }
  if (!Object.keys(files).length) return { error: why };
  return { zip: zipSync(files, { level: 6 }), filename: `${name.replace(/[^\w.\-+]/g, "_")}-${fmt}.zip` };
}
