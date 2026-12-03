import Link from "next/link";
import { notFound } from "next/navigation";
import { batchCovers } from "@/lib/covers/server";
import { candidateByKey } from "@/lib/covers/candidates";
import { listingPhotoUrl } from "@/lib/storage";
import CoverReview, { type ReviewRow } from "./CoverReview";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const url = (key: string | null | undefined) => (key ? listingPhotoUrl(key).catch(() => "") : Promise.resolve(""));

// Cover review (spec Phase 6 section 3): original next to generated; approve, regenerate or keep the original.
export default async function BatchCoversPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await batchCovers(id);
  if (!data) notFound();
  const rows: ReviewRow[] = await Promise.all(
    data.items.map(async (i) => {
      const own = i.covers.filter((c) => !c.bakeoffId || c.id === i.approvedCoverId);
      const shown = own.find((c) => c.id === i.approvedCoverId) ?? own.find((c) => c.status === "READY") ?? own[0] ?? null;
      return {
        itemId: i.id,
        number: i.displayNumber ?? "",
        title: i.title ?? "",
        choice: i.coverChoice,
        approvedCoverId: i.approvedCoverId,
        originalUrl: await url(i.photos[0]?.b2Key),
        shown: shown && {
          id: shown.id,
          status: shown.status,
          url: await url(shown.b2Key),
          deltaE: shown.colorDeltaE,
          error: shown.error,
          model: candidateByKey(shown.candidateKey)?.label ?? shown.candidateKey,
        },
        working: own.filter((c) => c.status === "QUEUED" || c.status === "RUNNING").map((c) => c.id),
        attempts: own.length,
      };
    }),
  );
  const chosen = candidateByKey(data.chosenKey);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/listing/batches/${id}/finalize`} className="text-xs text-[#a83c8f] underline">
          ← Numbers list
        </Link>
        <h1 className="page-title text-xl mt-1">Covers: {data.batch.name ?? data.batch.createdAt.toLocaleDateString()}</h1>
        <p className="text-sm text-neutral-500 mt-1 max-w-3xl">
          Approve a cover only if colour, pattern, hardware and fit match the original. Otherwise regenerate it or keep
          the original photo. Nothing goes to Whatnot without your choice.
        </p>
      </div>
      <CoverReview batchId={id} rows={rows} modelLabel={chosen ? `${chosen.label} (about $${chosen.estCostUsd.toFixed(3)} a cover)` : null} />
    </div>
  );
}
