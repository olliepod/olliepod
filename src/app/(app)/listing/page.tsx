import Link from "next/link";
import { listBatches } from "@/lib/listing/server";
import { createBatchAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ListingHome() {
  const batches = await listBatches();
  return (
    <div className="flex flex-col gap-8 max-w-3xl">
      <div>
        <h1 className="page-title text-xl">Whatnot listings</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Photograph a stack of items with a separator card between each, upload the photos, check the
          drafts, then finalize to get item numbers.
        </p>
      </div>

      <form action={createBatchAction} className="flex flex-wrap items-end gap-3 rounded-lg border border-neutral-200 p-4">
        <label className="flex flex-col gap-1 text-xs text-neutral-600 grow">
          Batch name (optional)
          <input name="name" className="rounded border border-neutral-300 px-3 py-2 text-sm" placeholder="e.g. Dec 1 stack" />
        </label>
        <button type="submit" className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white">
          New batch
        </button>
      </form>

      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <Link href="/listing/separator" className="text-[#a83c8f] underline">
          Print the separator card
        </Link>
        <Link href="/listing/measurements" className="text-[#a83c8f] underline">
          Add measurements
        </Link>
        <Link href="/listing/labels" className="text-[#a83c8f] underline">
          Labels
        </Link>
        <Link href="/listing/covers" className="text-[#a83c8f] underline">
          Cover photos
        </Link>
        <Link href="/listing/shows" className="text-[#a83c8f] underline">
          Shows
        </Link>
        <Link href="/listing/evergreen" className="text-[#a83c8f] underline">
          Dividers and 000A
        </Link>
        <Link href="/listing/prices" className="text-[#a83c8f] underline">
          Prices
        </Link>
        <Link href="/listing/aging" className="text-[#a83c8f] underline">
          Aging list
        </Link>
        <Link href="/listing/backup" className="text-[#a83c8f] underline">
          Backups
        </Link>
        <Link href="/listing/setup" className="text-[#a83c8f] underline">
          Setup check
        </Link>
        <Link href="/listing/wipe" className="text-neutral-500 underline">
          Clean slate (one-time)
        </Link>
      </div>

      <div>
        <h2 className="text-sm font-semibold text-neutral-900 mb-2">Batches</h2>
        {batches.length === 0 ? (
          <p className="text-sm text-neutral-500">No batches yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-neutral-200">
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs text-neutral-500 border-b border-neutral-200">
                  <th className="py-2 pl-4 pr-4 font-medium">Batch</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium text-right">Photos</th>
                  <th className="py-2 pr-4 font-medium text-right">Items</th>
                  <th className="py-2 pr-4 font-medium text-right">Approved</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className="border-t border-neutral-200">
                    <td className="py-2 pl-4 pr-4 text-sm">
                      <Link href={`/listing/batches/${b.id}`} className="text-[#a83c8f] underline">
                        {b.name ?? b.createdAt.toLocaleDateString()}
                      </Link>
                    </td>
                    <td className="py-2 pr-4 text-sm text-neutral-600">{b.status.toLowerCase()}</td>
                    <td className="py-2 pr-4 text-sm text-neutral-600 text-right">{b.photoCount}</td>
                    <td className="py-2 pr-4 text-sm text-neutral-600 text-right">{b.itemCount}</td>
                    <td className="py-2 pr-4 text-sm text-neutral-600 text-right">{b.approvedCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
