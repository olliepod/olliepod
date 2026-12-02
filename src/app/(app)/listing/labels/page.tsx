import Link from "next/link";
import { CHROME_PRINT_SETTINGS, calibrationPages } from "@/lib/labels/layout";
import { printableBatches } from "@/lib/labels/server";
import LabelSvg from "../LabelSvg";
import ReprintOne from "./ReprintOne";
import ScanTest from "./ScanTest";

export const dynamic = "force-dynamic";

// Labels screen (spec Phase 2): print a batch, reprint one, calibration, separator card, scan test.
export default async function LabelsPage() {
  const batches = await printableBatches();
  const sample = calibrationPages()[1];
  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Labels</h1>
        <p className="text-sm text-neutral-500 mt-1">
          One 2 x 1 inch label per item: barcode on top, item number underneath. Labels open as a PDF; print them from
          Chrome with the settings below.
        </p>
      </div>

      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-neutral-900">Chrome print settings</h2>
        <ol className="list-decimal pl-5 text-sm text-neutral-800 flex flex-col gap-1">
          <li>Open the PDF, then press Ctrl+P (Cmd+P on a Mac).</li>
          <li>Destination: your label printer.</li>
          <li>
            Click “More settings” and set:
            <ul className="list-disc pl-5 mt-1">
              {CHROME_PRINT_SETTINGS.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </li>
          <li>Print. Chrome remembers these settings for next time.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-4">
          <LabelSvg page={sample} width={160} />
          <div className="flex flex-col gap-2 text-sm">
            <a href="/api/listing/labels/calibration" target="_blank" rel="noreferrer" className="self-start rounded-full bg-[#a83c8f] px-4 py-2 font-medium text-white">
              Print the calibration labels
            </a>
            <p className="text-xs text-neutral-500 max-w-sm">
              Six labels: a ruler (the 1 in mark should measure exactly 1 inch, and the thin frame should show on all four
              sides) and five sample labels to test scanning. Do this once before printing a real batch.
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-neutral-900">Print a batch</h2>
        {batches.length === 0 ? (
          <p className="text-sm text-neutral-500">No finalized batches yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-neutral-100">
            {batches.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/listing/batches/${b.id}/labels`} className="text-sm text-[#a83c8f] underline">
                  {b.name}
                </Link>
                <span className="flex items-center gap-3 text-xs text-neutral-500">
                  {b.items} label{b.items === 1 ? "" : "s"}
                  <a href={`/api/listing/batches/${b.id}/labels`} target="_blank" rel="noreferrer" className="rounded-full border border-[#a83c8f] px-3 py-1 text-[#a83c8f]">
                    Print all
                  </a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-neutral-900">Reprint one label</h2>
        <p className="text-xs text-neutral-500">By item number or barcode ID. Labels voided by an un-finalize are never reprinted.</p>
        <ReprintOne />
      </section>

      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-neutral-900">Scan test</h2>
        <p className="text-xs text-neutral-500">Click the box, then scan a label with the barcode scanner. Each scan shows what was read and whether it matches an item.</p>
        <ScanTest />
      </section>

      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-neutral-900">Separator card</h2>
        <p className="text-xs text-neutral-500">A full-page card with the NEXT ITEM code, for photographing between items. Print it on plain paper.</p>
        <div className="flex gap-3 text-sm">
          <a href="/api/listing/separator-card" target="_blank" rel="noreferrer" className="rounded-full border border-[#a83c8f] px-4 py-1.5 text-[#a83c8f]">
            Separator card PDF
          </a>
        </div>
      </section>
    </div>
  );
}
