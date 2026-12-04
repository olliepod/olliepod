import Link from "next/link";
import { notFound } from "next/navigation";
import { batchCovers } from "@/lib/covers/server";
import { candidateByKey, upgradeFor } from "@/lib/covers/candidates";
import { listingPhotoUrl } from "@/lib/storage";
import CoverReview, { type ReviewRow } from "./CoverReview";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const url = (key: string | null | undefined) => (key ? listingPhotoUrl(key).catch(() => "") : Promise.resolve(""));
const cents = (usd: number) => `${(usd * 100).toFixed(1).replace(/\.0$/, "")}¢`;
const label = (key: string) => candidateByKey(key)?.label ?? key;

// Cover review (spec Phase 6 section 3): original next to generated; approve, regenerate or keep the original.
export default async function BatchCoversPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await batchCovers(id);
  if (!data) notFound();
  const rows: ReviewRow[] = await Promise.all(
    data.items.map(async (i) => {
      const own = i.covers.filter((c) => !c.bakeoffId || c.id === i.approvedCoverId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const ready = own.filter((c) => c.status === "READY");
      // The newest finished try is shown big; earlier finished tries stay small beside it, so an
      // earlier one can still be approved if the new one came out worse.
      const shown = ready[0] ?? own[0] ?? null;
      const earlier = ready.slice(1).filter((c, n) => n < 4 || c.id === i.approvedCoverId);
      const working = own.filter((c) => c.status === "QUEUED" || c.status === "RUNNING");
      const newest = own[0];
      const note: ReviewRow["note"] =
        shown?.status !== "READY"
          ? null
          : working.length
            ? { kind: "working", text: `Making a new cover with ${label(working[0].candidateKey)}…` }
            : newest.status === "FAILED"
              ? { kind: "failed", text: `The last try (${label(newest.candidateKey)}) failed: ${newest.error ?? "no reason given"}` }
              : null;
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
          model: label(shown.candidateKey),
        },
        earlier: await Promise.all(earlier.map(async (c) => ({ id: c.id, url: await url(c.b2Key), deltaE: c.colorDeltaE, model: label(c.candidateKey) }))),
        note,
        working: working.map((c) => c.id),
        attempts: own.length,
      };
    }),
  );
  const chosen = candidateByKey(data.chosenKey);
  const up = upgradeFor(data.chosenKey);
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
      <CoverReview
        batchId={id}
        rows={rows}
        modelLabel={chosen ? `${chosen.label} (about ${cents(chosen.estCostUsd)} a cover)` : null}
        upgrade={up && { button: up.button, cost: cents(up.candidate.estCostUsd) }}
      />
    </div>
  );
}
