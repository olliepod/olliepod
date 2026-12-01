"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { finalizeAction, unfinalizeAction, type FinalizeResult } from "./actions";

export default function FinalizeControls({ batchId, open, approvedCount, total, canUnfinalize }: { batchId: string; open: boolean; approvedCount: number; total: number; canUnfinalize: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<FinalizeResult | null>(null);

  function run(fn: () => Promise<FinalizeResult>) {
    start(async () => {
      const r = await fn();
      setResult(r);
      router.refresh();
    });
  }

  const held = total - approvedCount;

  return (
    <div className="flex flex-col gap-3">
      {open ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pending || approvedCount === 0}
            onClick={() => {
              const msg = held > 0 ? `Finalize ${approvedCount} approved item${approvedCount === 1 ? "" : "s"}? ${held} not approved will be on HOLD.` : `Finalize all ${approvedCount} items?`;
              if (confirm(msg)) run(() => finalizeAction(batchId));
            }}
            className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {pending ? "Finalizing…" : `Finalize ${approvedCount} item${approvedCount === 1 ? "" : "s"}`}
          </button>
          <span className="text-xs text-neutral-500">
            {approvedCount === 0 ? "Approve items on the review screen first." : held > 0 ? `${held} not approved: they will show HOLD.` : "Every item is approved."}
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {canUnfinalize ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => confirm("Un-finalize? All numbers in this batch are released and printed labels become void.") && run(() => unfinalizeAction(batchId))}
              className="rounded-full border border-red-300 px-4 py-1.5 text-xs text-red-700"
            >
              {pending ? "Working…" : "Un-finalize"}
            </button>
          ) : (
            <span className="text-xs text-neutral-500">Items from this batch are in Whatnot, so it can no longer be un-finalized.</span>
          )}
        </div>
      )}
      {result && (
        <p role="status" className={`rounded-lg px-4 py-2 text-sm ${result.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {result.ok ? result.message : result.error}
        </p>
      )}
    </div>
  );
}
