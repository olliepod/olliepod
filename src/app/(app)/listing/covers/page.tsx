import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { candidateByKey } from "@/lib/covers/candidates";
import { getSettings } from "@/lib/listing/server";

export const dynamic = "force-dynamic";

// Covers hub (spec Phase 6): the chosen model, the bake-off, the prompt, and each batch's progress.
export default async function CoversHub() {
  const settings = await getSettings();
  const chosen = candidateByKey(settings.coverCandidateKey);
  const batches = await prisma.wnBatch.findMany({ where: { status: { not: "OPEN" } }, orderBy: { finalizedAt: "desc" }, take: 20 });
  const counts = await prisma.wnItem.groupBy({
    by: ["batchId", "coverChoice"],
    where: { batchId: { in: batches.map((b) => b.id) }, status: { in: ["FINALIZED", "PUSHED", "LISTED", "UNSOLD", "RETURNED"] } },
    _count: true,
  });
  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Cover photos</h1>
        <p className="text-sm text-neutral-500 mt-1">
          AI catalog covers made from your item photos with your prompt. Nothing becomes a listing cover until you approve
          it.
        </p>
      </div>

      <section className="rounded-lg border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          <div className="text-xs text-neutral-500">Image model in use</div>
          <div className="font-semibold text-neutral-900">{chosen ? `${chosen.label} · ${chosen.maker}` : "Not chosen yet: run the bake-off"}</div>
          {chosen && <div className="text-xs text-neutral-500">About ${chosen.estCostUsd.toFixed(3)} a cover. {chosen.priceNote}</div>}
        </div>
        <div className="flex gap-2">
          <Link href="/listing/covers/bakeoff" className="rounded-full bg-[#a83c8f] px-4 py-2 text-sm font-medium text-white">
            Bake-off
          </Link>
          <Link href="/listing/covers/prompt" className="rounded-full border border-[#a83c8f] px-4 py-2 text-sm text-[#a83c8f]">
            Prompt
          </Link>
        </div>
      </section>

      <section className="rounded-lg border border-neutral-200 p-4">
        <h2 className="text-sm font-semibold text-neutral-900 mb-2">Batches</h2>
        {batches.length === 0 ? (
          <p className="text-sm text-neutral-500">No finalized batches yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-neutral-100">
            {batches.map((b) => {
              const c = (choice: string) => counts.find((x) => x.batchId === b.id && x.coverChoice === choice)?._count ?? 0;
              const total = c("NONE") + c("GENERATED") + c("ORIGINAL");
              return (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <Link href={`/listing/batches/${b.id}/covers`} className="text-[#a83c8f] underline">
                    {b.name ?? b.createdAt.toLocaleDateString()}
                  </Link>
                  <span className="text-xs text-neutral-500">
                    {c("GENERATED")} AI cover{c("GENERATED") === 1 ? "" : "s"} approved · {c("ORIGINAL")} kept original · {c("NONE")} to do (of {total})
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
