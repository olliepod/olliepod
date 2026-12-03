import Link from "next/link";
import { CANDIDATES, candidateByKey } from "@/lib/covers/candidates";
import { bakeoffChoices, getBakeoff, latestBakeoffId, summarize } from "@/lib/covers/server";
import { listingPhotoUrl } from "@/lib/storage";
import BakeoffSetup from "./BakeoffSetup";
import BakeoffResults, { type ResultCell } from "./BakeoffResults";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const url = (key: string | null | undefined) => (key ? listingPhotoUrl(key).catch(() => "") : Promise.resolve(""));

// Bake-off (spec Phase 6 section 1): the same items through several image models, side by side.
export default async function BakeoffPage({ searchParams }: { searchParams: Promise<{ id?: string; new?: string }> }) {
  const sp = await searchParams;
  const id = sp.new ? null : (sp.id ?? (await latestBakeoffId()));
  const data = id ? await getBakeoff(id) : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/listing/covers" className="text-xs text-[#a83c8f] underline">
          ← Cover photos
        </Link>
        <h1 className="page-title text-xl mt-1">Bake-off</h1>
        <p className="text-sm text-neutral-500 mt-1 max-w-3xl">
          The same items through each image model, with your prompt. Rate each cover for accuracy (prints, hardware,
          stitching, logos, fit), then pick the model to use for every cover.
        </p>
      </div>
      {data ? await results(data) : await setup()}
    </div>
  );
}

async function setup() {
  const { items, picked } = await bakeoffChoices();
  return (
    <BakeoffSetup
      items={items.map((i) => ({ id: i.id, label: `${i.displayNumber} · ${i.title ?? i.descPhrase ?? ""}` }))}
      picked={picked.map((p) => ({ id: p.item.id, reason: p.reason }))}
      candidates={CANDIDATES.map((c) => ({ key: c.key, label: c.label, maker: c.maker, estCostUsd: c.estCostUsd, priceNote: c.priceNote }))}
    />
  );
}

async function results(data: NonNullable<Awaited<ReturnType<typeof getBakeoff>>>) {
  const { bakeoff, items } = data;
  const cells: ResultCell[] = await Promise.all(
    bakeoff.covers.map(async (c) => ({
      id: c.id,
      itemId: c.itemId,
      candidateKey: c.candidateKey,
      status: c.status,
      url: await url(c.b2Key),
      seconds: c.durationMs != null ? Math.round(c.durationMs / 1000) : null,
      deltaE: c.colorDeltaE,
      rating: c.rating,
      error: c.error,
    })),
  );
  const originals = await Promise.all(items.map(async (i) => ({ id: i.id, number: i.displayNumber ?? "", title: i.title ?? "", url: await url(i.photos[0]?.b2Key) })));
  return (
    <BakeoffResults
      bakeoffId={bakeoff.id}
      winnerKey={bakeoff.winnerKey}
      createdAt={bakeoff.createdAt.toLocaleDateString()}
      items={originals}
      candidates={bakeoff.candidateKeys.map((k) => ({ key: k, label: candidateByKey(k)?.label ?? k, maker: candidateByKey(k)?.maker ?? "" }))}
      cells={cells}
      summary={summarize(bakeoff.covers, bakeoff.candidateKeys)}
    />
  );
}
