import Link from "next/link";
import { notFound } from "next/navigation";
import { getFinalizeView, previewFinalize } from "@/lib/listing/finalize";
import FinalizeControls from "./FinalizeControls";
import PrintListButton from "./PrintListButton";

export const dynamic = "force-dynamic";

export default async function FinalizePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await getFinalizeView(id);
  if (!view) notFound();
  const { batch, items } = view;
  const open = batch.status === "OPEN";
  const plan = open ? await previewFinalize(id) : null;
  const planned = new Map(plan?.rows.map((r) => [r.id, r.hold ? null : r.displayNumber]) ?? []);
  const approvedCount = items.filter((i) => i.status === "APPROVED").length;
  const name = batch.name ?? batch.createdAt.toLocaleDateString();

  return (
    <div className="flex flex-col gap-6">
      <div className="print:hidden">
        <Link href={`/listing/batches/${id}/review`} className="text-xs text-[#a83c8f] underline">
          ← Back to review
        </Link>
        <h1 className="page-title text-xl mt-1">{open ? "Finalize" : "Numbers"}: {name}</h1>
        <p className="text-sm text-neutral-500 mt-1">
          {open
            ? "Finalizing gives every approved item its number and barcode ID, in stack order. Items not approved stay on HOLD in their place, so the labels line up with the physical stack."
            : `Finalized ${batch.finalizedAt?.toLocaleDateString() ?? ""}. Items marked HOLD were not approved and have no number.`}
        </p>
      </div>

      <div className="print:hidden">
        <FinalizeControls batchId={id} open={open} approvedCount={approvedCount} total={items.length} canUnfinalize={view.canUnfinalize} />
      </div>

      <section>
        <div className="flex items-center justify-between mb-2 print:hidden">
          <h2 className="text-sm font-semibold text-neutral-900">{open ? "What finalize will assign" : "Stack order"}</h2>
          {!open && (
            <span className="flex items-center gap-2">
              <Link href={`/listing/batches/${id}/labels`} className="rounded-full bg-[#a83c8f] px-4 py-1.5 text-xs font-medium text-white">
                Labels
              </Link>
              <Link href={`/listing/batches/${id}/covers`} className="rounded-full bg-[#a83c8f] px-4 py-1.5 text-xs font-medium text-white">
                Covers
              </Link>
              <PrintListButton />
            </span>
          )}
        </div>
        <h2 className="hidden print:block text-lg font-bold mb-2">{name}: stack order</h2>
        {items.length === 0 ? (
          <p className="text-sm text-neutral-500">No items in this batch.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 print:border-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-neutral-500 border-b border-neutral-200">
                  <th className="py-2 pl-3 pr-3 font-medium">#</th>
                  <th className="py-2 pr-3 font-medium">Number</th>
                  <th className="py-2 pr-3 font-medium">Barcode ID</th>
                  <th className="py-2 pr-3 font-medium">Title</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const number = open ? planned.get(i.id) : i.displayNumber;
                  const hold = !number;
                  return (
                    <tr key={i.id} className={`border-t border-neutral-200 ${hold ? "bg-amber-50 print:bg-transparent" : ""}`}>
                      <td className="py-1.5 pl-3 pr-3 text-neutral-500">{i.stackPosition}</td>
                      <td className="py-1.5 pr-3 font-semibold">{hold ? <span className="text-amber-800">HOLD</span> : open ? <span className="text-neutral-500">{number}</span> : number}</td>
                      <td className="py-1.5 pr-3 font-mono text-xs">{hold ? "—" : open ? <span className="text-neutral-400">at finalize</span> : i.barcodeId}</td>
                      <td className="py-1.5 pr-3">{hold ? <span className="text-neutral-500">not approved</span> : open ? <span className="text-neutral-400">written at finalize</span> : i.title}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {open && items.length > 0 && <p className="mt-2 text-xs text-neutral-500 print:hidden">Grey numbers are a preview. They are fixed only when you press Finalize.</p>}
      </section>
    </div>
  );
}
