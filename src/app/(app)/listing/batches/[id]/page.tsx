import Link from "next/link";
import { notFound } from "next/navigation";
import { getBatchWithItems } from "@/lib/listing/server";
import { listingPhotoUrl } from "@/lib/storage";
import BatchWorkspace, { type WorkspaceItem, type WorkspacePhoto } from "./BatchWorkspace";

export const dynamic = "force-dynamic";

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getBatchWithItems(id);
  if (!data) notFound();

  async function toPhoto(p: { id: string; b2Key: string; kind: string; fileName: string | null }): Promise<WorkspacePhoto> {
    let url = "";
    try {
      url = await listingPhotoUrl(p.b2Key);
    } catch {
      // Storage not configured (e.g. a preview without B2 keys): show the photo as missing.
    }
    return { id: p.id, url, kind: p.kind, fileName: p.fileName };
  }

  const unassigned = await Promise.all(data.unassigned.map(toPhoto));
  const items: WorkspaceItem[] = await Promise.all(
    data.items.map(async (i) => ({
      id: i.id,
      stackPosition: i.stackPosition,
      status: i.status,
      photos: await Promise.all(i.photos.map(toPhoto)),
    })),
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← All batches
        </Link>
        <h1 className="page-title text-xl mt-1">{data.batch.name ?? `Batch ${data.batch.createdAt.toLocaleDateString()}`}</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Status: {data.batch.status.toLowerCase()}
          {data.batch.status !== "OPEN" && (
            <>
              {" · "}
              <Link href={`/listing/batches/${id}/finalize`} className="text-[#a83c8f] underline">
                Numbers list
              </Link>
              {" · "}
              <Link href={`/listing/batches/${id}/labels`} className="text-[#a83c8f] underline">
                Labels
              </Link>
              {" · "}
              <Link href={`/listing/batches/${id}/covers`} className="text-[#a83c8f] underline">
                Covers
              </Link>
              {" · "}
              <Link href={`/listing/batches/${id}/push`} className="text-[#a83c8f] underline">
                Send to Whatnot
              </Link>
            </>
          )}
        </p>
      </div>
      <BatchWorkspace batchId={id} locked={data.batch.status !== "OPEN"} unassigned={unassigned} items={items} />
    </div>
  );
}
