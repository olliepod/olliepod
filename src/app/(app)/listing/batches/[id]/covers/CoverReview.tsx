"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { colorVerdict } from "@/lib/covers/verdict";
import { approveCoverAction, generateCoverAction, generateMissingAction, keepOriginalAction, undoChoiceAction, type Result } from "../../../covers/actions";
import { useCoverPolling } from "../../../covers/useCoverPolling";

export interface ReviewRow {
  itemId: string;
  number: string;
  title: string;
  choice: string;
  approvedCoverId: string | null;
  originalUrl: string;
  shown: { id: string; status: string; url: string; deltaE: number | null; error: string | null; model: string } | null;
  working: string[];
  attempts: number;
}

const img = "h-56 w-56 rounded object-cover bg-neutral-100";

export default function CoverReview({ batchId, rows, modelLabel }: { batchId: string; rows: ReviewRow[]; modelLabel: string | null }) {
  const router = useRouter();
  const { error: pollError } = useCoverPolling(rows.flatMap((r) => r.working));
  const [notice, setNotice] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const todo = rows.filter((r) => r.choice === "NONE").length;

  function act(fn: () => Promise<Result>) {
    start(async () => {
      const r = await fn();
      setNotice(r.ok ? (r.message ? r : null) : r);
      router.refresh();
    });
  }

  if (!modelLabel) {
    return (
      <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Pick an image model first: <Link href="/listing/covers/bakeoff" className="underline">run the bake-off</Link>.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-neutral-600">Model: {modelLabel}</span>
        <span className="text-neutral-600">· {todo} of {rows.length} still need a choice</span>
        <button type="button" disabled={pending} onClick={() => act(() => generateMissingAction(batchId))} className="ml-auto rounded-full bg-[#a83c8f] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          Make covers for items without one
        </button>
      </div>
      {notice && <p role="status" className={`rounded px-3 py-2 text-sm ${notice.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{notice.ok ? notice.message : notice.error}</p>}
      {pollError && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{pollError}</p>}

      <ul className="flex flex-col gap-4">
        {rows.map((r) => {
          const verdict = colorVerdict(r.shown?.deltaE ?? null);
          const approved = r.choice === "GENERATED" && r.shown?.id === r.approvedCoverId;
          return (
            <li key={r.itemId} className={`rounded-lg border p-3 ${r.choice === "NONE" ? "border-neutral-200" : "border-green-300 bg-green-50/40"}`}>
              <div className="mb-2 flex flex-wrap items-baseline gap-2">
                <strong className="text-sm">{r.title || r.number}</strong>
                <span className="ml-auto text-xs font-medium text-green-800">
                  {r.choice === "GENERATED" ? "AI cover approved" : r.choice === "ORIGINAL" ? "Keeping the original" : ""}
                </span>
              </div>
              <div className="flex flex-wrap gap-4">
                <figure>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {r.originalUrl ? <img src={r.originalUrl} alt={`Original ${r.number}`} className={img} /> : <div className={img} />}
                  <figcaption className="mt-1 text-xs text-neutral-500">Original photo</figcaption>
                </figure>
                <figure>
                  {r.shown?.status === "READY" && r.shown.url ? (
                    <a href={r.shown.url} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={r.shown.url} alt={`Generated cover ${r.number}`} className={`${img} ${approved ? "ring-4 ring-green-400" : ""}`} />
                    </a>
                  ) : (
                    <div className={`${img} flex items-center justify-center p-3 text-center text-xs ${r.shown?.status === "FAILED" ? "text-red-700" : "text-neutral-500"}`}>
                      {!r.shown ? "No cover yet" : r.shown.status === "FAILED" ? r.shown.error ?? "Failed" : "Making the cover…"}
                    </div>
                  )}
                  <figcaption className="mt-1 text-xs text-neutral-500">
                    {r.shown ? `${r.shown.model}${r.attempts > 1 ? ` · attempt ${r.attempts}` : ""}` : ""}
                    {r.shown?.status === "READY" && verdict !== "unknown" && (
                      <span className={verdict === "close" ? "text-green-800" : verdict === "check" ? "text-amber-700" : "text-red-700"}> · colour {verdict}</span>
                    )}
                  </figcaption>
                </figure>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-sm">
                {r.shown?.status === "READY" && !approved && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => (verdict !== "shifted" || confirm("The colour check says this cover's colour shifted. Approve anyway?")) && act(() => approveCoverAction(batchId, r.shown!.id))}
                    className="rounded-full bg-[#a83c8f] px-4 py-1.5 font-medium text-white disabled:opacity-50"
                  >
                    Approve
                  </button>
                )}
                <button type="button" disabled={pending || r.working.length > 0} onClick={() => act(() => generateCoverAction(batchId, r.itemId))} className="rounded-full border border-[#a83c8f] px-4 py-1.5 text-[#a83c8f] disabled:opacity-40">
                  {r.shown ? "Regenerate" : "Make cover"}
                </button>
                {r.choice !== "ORIGINAL" && (
                  <button type="button" disabled={pending} onClick={() => act(() => keepOriginalAction(batchId, r.itemId))} className="rounded-full border border-neutral-300 px-4 py-1.5 text-neutral-700">
                    Keep original
                  </button>
                )}
                {r.choice !== "NONE" && (
                  <button type="button" disabled={pending} onClick={() => act(() => undoChoiceAction(batchId, r.itemId))} className="text-xs text-neutral-500 underline">
                    Undo choice
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
