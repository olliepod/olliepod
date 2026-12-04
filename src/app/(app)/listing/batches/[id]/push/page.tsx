import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { pushProblems, type PushableItem } from "@/lib/whatnot/listingMap";
import { listingPhotoUrl } from "@/lib/storage";
import PushPanel, { type PushRow } from "./PushPanel";

export const dynamic = "force-dynamic";
// Server actions on this page (push, photo checks) run several Whatnot calls each.
export const maxDuration = 120;

export default async function PushPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const batch = await prisma.wnBatch.findUnique({ where: { id } });
  if (!batch) notFound();

  const items = await prisma.wnItem.findMany({
    where: { batchId: id, status: { in: ["FINALIZED", "PUSHED", "LISTED", "UNSOLD", "RETURNED", "SOLD"] } },
    orderBy: { stackPosition: "asc" },
    include: {
      photos: { where: { deletedAt: null, hidden: false, kind: { not: "SEPARATOR" } }, orderBy: { position: "asc" }, take: 1 },
      covers: { select: { id: true, b2Key: true } },
    },
  });

  const rows: PushRow[] = await Promise.all(
    items.map(async (i) => {
      const cover = i.coverChoice === "GENERATED" ? i.covers.find((c) => c.id === i.approvedCoverId)?.b2Key : i.photos[0]?.b2Key;
      let thumb = "";
      if (cover && !i.originalsDeletedAt) {
        try {
          thumb = await listingPhotoUrl(cover);
        } catch {
          // storage not configured: no thumbnail
        }
      }
      const problems = i.status === "FINALIZED" ? pushProblems(i as unknown as PushableItem, i.coverChoice !== "NONE") : [];
      return {
        id: i.id,
        position: i.stackPosition,
        number: i.displayNumber ?? "",
        title: i.title ?? "",
        price: i.price,
        status: i.status,
        pushStatus: i.pushStatus,
        pushError: i.pushError,
        coverChoice: i.coverChoice,
        problems,
        syncPending: i.whatnotSyncPending,
        syncError: i.whatnotSyncError,
        copyVerified: i.whatnotCopyVerifiedAt != null,
        originalsDeleted: i.originalsDeletedAt != null,
        thumb,
      };
    }),
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/listing/batches/${id}`} className="text-xs text-[#a83c8f] underline">
          ← {batch.name ?? "Batch"}
        </Link>
        <h1 className="page-title text-xl mt-1">Send to Whatnot</h1>
        <p className="text-sm text-neutral-500 mt-1 max-w-2xl">
          Each item becomes an auction listing with your Reduced shipping, quantity 1, and its approved cover first. Sending
          again updates what is already there; it never makes a second listing.
        </p>
      </div>
      <PushPanel batchId={id} rows={rows} />
    </div>
  );
}
