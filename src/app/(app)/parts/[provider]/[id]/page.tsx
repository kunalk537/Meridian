import type { Metadata } from "next";
import { DetailClient } from "@/components/detail/DetailClient";
import { type ComponentDetails, excludeNone } from "@/lib/domain/models";
import { getProvider, ProviderError } from "@/lib/domain/providers/registry";

type Params = { params: Promise<{ provider: string; id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { provider, id } = await params;
  const partId = decodeURIComponent(id);
  try {
    return { title: `${(await getProvider(provider).fetchDetails(partId)).mpn} — Meridian` };
  } catch {
    return { title: `${partId} — Meridian` };
  }
}

export default async function PartDetailPage({ params }: Params) {
  const { provider, id } = await params;
  const partId = decodeURIComponent(id);
  let details: ComponentDetails;
  try {
    details = excludeNone(await getProvider(provider).fetchDetails(partId));
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    // "The source is down" and "no such part" need different next steps, so show the reason.
    return (
      <div className="mx-auto max-w-[640px] px-8 py-16 text-center">
        <h1 className="h1">Couldn&apos;t load {partId}</h1>
        <p className="mb-5 text-ink2">{e.message}</p>
        <a className="btn pri no-underline" href={`/results?q=${encodeURIComponent(partId)}`}>Search for it</a>
      </div>
    );
  }
  return <DetailClient part={details} />;
}
