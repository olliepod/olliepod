import Link from "next/link";
import { CONFIRM_PHRASE, countInventory } from "@/lib/listing/wipe";
import WipeForm from "./WipeForm";

export const dynamic = "force-dynamic";

const LABELS: Record<string, string> = {
  saleBundleComponent: "Bundle sale components",
  sale: "Imported sales",
  saleImport: "Sale imports",
  raidTrainPull: "Raid train pulls",
  raidTrain: "Raid trains",
  deathPileEntry: "Death pile entries",
  deathPile: "Death pile",
  resolvedNeedsWashUnit: "Resolved needs-wash units",
  needsWashQueueItem: "Needs-wash queue",
  orderLine: "Order lines",
  haulSortEntry: "Haul sort entries",
  receipt: "Receipts",
  haul: "Hauls",
  bucketTransferLog: "Bucket transfers",
  startingCountEntry: "Starting counts",
  categoryBucket: "Category buckets",
};

export default async function WipePage() {
  const counts = await countInventory();
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Clean slate</h1>
        <p className="text-sm text-neutral-500 mt-1">
          One-time wipe of the old inventory data so the new Whatnot system starts clean. The existing screens stay
          where they are, just empty. This cannot be undone from here, so take a database snapshot first.
        </p>
      </div>

      <section className="rounded-lg border border-neutral-200 p-4">
        <h2 className="text-sm font-semibold text-neutral-900 mb-2">What will be deleted right now ({total} rows)</h2>
        <table className="w-full text-sm">
          <tbody>
            {Object.entries(counts).map(([k, n]) => (
              <tr key={k} className="border-t border-neutral-100">
                <td className="py-1 text-neutral-700">{LABELS[k] ?? k}</td>
                <td className="py-1 text-right text-neutral-600">{n}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-neutral-500">
          Not touched: the new Whatnot listing tables, your login, and anything outside OlliePod (such as the household
          budgeting app). Receipt photos already uploaded stay in Backblaze; only their records are removed.
        </p>
      </section>

      <WipeForm phrase={CONFIRM_PHRASE} total={total} />
    </div>
  );
}
