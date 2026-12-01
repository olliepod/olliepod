"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReviewItem } from "@/lib/listing/reviewTypes";
import { approveAllCompleteAction } from "./actions";
import ReviewCard from "./ReviewCard";

const AI_CONCURRENCY = 5;

export default function ReviewList({ batchId, locked, items, titleMax, brandUppercase }: { batchId: string; locked: boolean; items: ReviewItem[]; titleMax: number; brandUppercase: boolean }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const [run, setRun] = useState<{ total: number; done: number; failed: number } | null>(null);
  const running = useRef(false);

  const waiting = items.filter((i) => i.status === "DRAFT" && (i.aiStatus === "PENDING" || i.aiStatus === "FAILED" || i.aiStatus === "RUNNING"));
  const approved = items.filter((i) => i.status !== "DRAFT").length;

  async function runAi(targets: ReviewItem[]) {
    if (running.current || targets.length === 0) return;
    running.current = true;
    const progress = { total: targets.length, done: 0, failed: 0 };
    setRun({ ...progress });
    let next = 0;
    async function worker() {
      while (next < targets.length) {
        const item = targets[next++];
        try {
          const res = await fetch(`/api/listing/items/${item.id}/read`, { method: "POST" });
          if (!res.ok) progress.failed++;
        } catch {
          progress.failed++;
        }
        progress.done++;
        setRun({ ...progress });
        // Refresh now and then so finished cards fill in while the rest are still running.
        if (progress.done % 5 === 0) router.refresh();
      }
    }
    await Promise.all(Array.from({ length: Math.min(AI_CONCURRENCY, targets.length) }, worker));
    running.current = false;
    router.refresh();
  }

  async function approveAll() {
    const r = await approveAllCompleteAction(batchId);
    setNotice(`Approved ${r.approved}. ${r.incomplete ? `${r.incomplete} still need something filled in.` : "Nothing left to approve."}`);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-b border-neutral-200 bg-[#fffbfa]/95 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8">
        <span className="text-sm text-neutral-700">
          {items.length} items · {approved} approved
        </span>
        {!locked && (
          <>
            <button
              type="button"
              disabled={!!run && run.done < run.total}
              onClick={() => runAi(waiting)}
              className="rounded-full border border-[#a83c8f] px-4 py-1.5 text-xs font-medium text-[#a83c8f] disabled:opacity-50"
            >
              Read tags with AI ({waiting.length} waiting)
            </button>
            <button type="button" onClick={approveAll} className="rounded-full bg-[#a83c8f] px-4 py-1.5 text-xs font-medium text-white">
              Approve all complete
            </button>
            <a href={`/listing/batches/${batchId}/finalize`} className="ml-auto rounded-full border border-neutral-300 px-4 py-1.5 text-xs text-neutral-700">
              Finalize →
            </a>
          </>
        )}
        {run && (
          <div className="basis-full text-xs text-neutral-600">
            AI reading: {run.done} of {run.total}
            {run.failed > 0 && <span className="text-red-600"> · {run.failed} failed (use the button to retry)</span>}
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-100">
              <div className="h-full bg-[#a83c8f] transition-all" style={{ width: `${(run.done / run.total) * 100}%` }} />
            </div>
          </div>
        )}
        {notice && <p className="basis-full text-xs text-green-800">{notice}</p>}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-neutral-500">No items yet. Upload photos and group them first.</p>
      ) : (
        items.map((item) => <ReviewCard key={item.id} batchId={batchId} item={item} locked={locked} titleMax={titleMax} brandUppercase={brandUppercase} />)
      )}
    </div>
  );
}
