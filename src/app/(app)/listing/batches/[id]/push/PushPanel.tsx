"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteOriginalsAction, queuePushAction, retryItemAction, runPushStepAction, runSyncStepAction, verifyCopiesAction } from "../../../whatnotActions";

export interface PushRow {
  id: string;
  position: number;
  number: string;
  title: string;
  price: number | null;
  status: string;
  pushStatus: string;
  pushError: string | null;
  coverChoice: string;
  problems: string[];
  syncPending: boolean;
  syncError: string | null;
  copyVerified: boolean;
  originalsDeleted: boolean;
  thumb: string;
}

const STATUS_LABEL: Record<string, string> = { NONE: "Not sent", QUEUED: "Waiting", PUSHING: "Sending…", PUSHED: "On Whatnot", FAILED: "Failed" };

export default function PushPanel({ batchId, rows }: { batchId: string; rows: PushRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [notReady, setNotReady] = useState<{ number: string | null; problems: string[] }[]>([]);
  const stop = useRef(false);

  const sold = rows.filter((r) => r.status === "SOLD");
  const live = rows.filter((r) => r.status !== "SOLD");
  const pushed = live.filter((r) => r.pushStatus === "PUSHED").length;
  const failed = live.filter((r) => r.pushStatus === "FAILED").length;
  const waiting = live.filter((r) => r.pushStatus === "QUEUED" || r.pushStatus === "PUSHING").length;
  const unsent = live.filter((r) => r.pushStatus === "NONE");
  const ready = unsent.filter((r) => r.problems.length === 0).length;
  const pending = live.filter((r) => r.syncPending).length;
  const unverified = live.filter((r) => r.pushStatus === "PUSHED" && !r.copyVerified && !r.originalsDeleted);

  /** Sends queued items a few at a time until none are left (or Stop is pressed). */
  async function drain() {
    stop.current = false;
    let total = 0;
    let firstQueued = 0;
    for (let guard = 0; guard < 400 && !stop.current; guard++) {
      const r = await runPushStepAction(batchId);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const p = r.progress;
      if (guard === 0) firstQueued = p.queued + p.processedNow;
      total = Math.max(total, firstQueued);
      setProgress({ done: Math.max(0, total - p.queued), total });
      if (p.queued === 0 && p.pushing === 0) break;
      if (p.processedNow === 0) await new Promise((res) => setTimeout(res, 3000)); // another tab holds the items; wait
    }
  }

  async function send(includePushed: boolean) {
    setBusy("send");
    setError(null);
    setMessage(null);
    setNotReady([]);
    try {
      const q = await queuePushAction(batchId, includePushed);
      if (!q.ok) return setError(q.error);
      setNotReady(q.notReady.map((n) => ({ number: n.number, problems: n.problems })));
      if (q.queued === 0 && !includePushed && q.notReady.length === 0) setMessage("Nothing new to send.");
      await drain();
      setMessage((m) => m ?? "Done.");
    } finally {
      setProgress(null);
      setBusy(null);
      router.refresh();
    }
  }

  async function retry(itemId: string) {
    setBusy("retry");
    setError(null);
    try {
      await retryItemAction(batchId, itemId);
      await drain();
    } finally {
      setProgress(null);
      setBusy(null);
      router.refresh();
    }
  }

  async function sendUpdates() {
    setBusy("sync");
    setError(null);
    setMessage(null);
    const skip: string[] = [];
    let sent = 0;
    try {
      for (let guard = 0; guard < 400 && !stop.current; guard++) {
        const r = await runSyncStepAction(skip);
        if (!r.ok) return setError(r.error);
        sent += r.done;
        skip.push(...r.failed.map((f) => f.itemId));
        setProgress({ done: sent, total: sent + r.remaining });
        if (r.remaining - skip.length <= 0 || (r.done === 0 && r.failed.length === 0)) break;
      }
      setMessage(skip.length ? `${sent} updated. ${skip.length} could not be changed right now (see the reasons below); they stay marked and can be sent again later.` : `${sent} updated on Whatnot.`);
    } finally {
      setProgress(null);
      setBusy(null);
      router.refresh();
    }
  }

  async function checkPhotos() {
    setBusy("verify");
    setError(null);
    setMessage(null);
    let ok = 0;
    const notYet: string[] = [];
    try {
      const ids = unverified.map((r) => r.id);
      for (let i = 0; i < ids.length; i += 10) {
        const r = await verifyCopiesAction(batchId, ids.slice(i, i + 10));
        if (!r.ok) return setError(r.error);
        for (const c of r.checks) {
          if (c.ok) ok++;
          else notYet.push(`${rows.find((x) => x.id === c.itemId)?.number}: ${c.reason}`);
        }
        setProgress({ done: Math.min(i + 10, ids.length), total: ids.length });
      }
      setMessage(`Whatnot holds its own copy of the photos for ${ok} item${ok === 1 ? "" : "s"}.${notYet.length ? ` Not yet: ${notYet.slice(0, 5).join(" · ")}` : ""}`);
    } finally {
      setProgress(null);
      setBusy(null);
      router.refresh();
    }
  }

  async function removeOriginals(row: PushRow) {
    if (!window.confirm(`Delete the original photos of ${row.number} from storage? Whatnot's own copy stays. This cannot be undone.`)) return;
    setBusy("delete");
    setError(null);
    try {
      const r = await deleteOriginalsAction(batchId, row.id);
      if (!r.ok) setError(`${row.number}: ${r.error}`);
      else setMessage(`${row.number}: ${r.deleted} original photo${r.deleted === 1 ? "" : "s"} deleted.`);
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>
            <b>{pushed}</b> on Whatnot
          </span>
          <span>
            <b>{ready}</b> ready to send
          </span>
          {unsent.length - ready > 0 && (
            <span className="text-amber-700">
              <b>{unsent.length - ready}</b> not ready
            </span>
          )}
          {waiting > 0 && <span>{waiting} waiting</span>}
          {failed > 0 && (
            <span className="text-red-700">
              <b>{failed}</b> failed
            </span>
          )}
          {sold.length > 0 && <span className="text-neutral-500">{sold.length} sold</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy != null || (ready === 0 && failed === 0 && waiting === 0)} onClick={() => send(false)} className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy === "send" ? "Sending…" : `Send ${ready + failed || ""} to Whatnot`.replace("  ", " ")}
          </button>
          <button type="button" disabled={busy != null || pushed === 0} onClick={() => send(true)} className="rounded-full border border-[#a83c8f] px-4 py-2 text-sm text-[#a83c8f] disabled:opacity-50">
            Send again to update what is on Whatnot
          </button>
          {pending > 0 && (
            <button type="button" disabled={busy != null} onClick={sendUpdates} className="rounded-full border border-amber-600 px-4 py-2 text-sm text-amber-800 disabled:opacity-50">
              {busy === "sync" ? "Updating…" : `Send ${pending} change${pending === 1 ? "" : "s"} (price, measurements)`}
            </button>
          )}
          {busy && (
            <button type="button" onClick={() => (stop.current = true)} className="rounded-full border border-neutral-300 px-4 py-2 text-sm text-neutral-600">
              Stop after this step
            </button>
          )}
        </div>
        {progress && progress.total > 0 && (
          <div>
            <div className="h-2 rounded bg-neutral-100 overflow-hidden">
              <div className="h-full bg-[#a83c8f]" style={{ width: `${Math.min(100, (progress.done / progress.total) * 100)}%` }} />
            </div>
            <p className="text-xs text-neutral-500 mt-1">
              {progress.done} of {progress.total}
            </p>
          </div>
        )}
        {message && <p className="text-sm text-neutral-800">{message}</p>}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {notReady.length > 0 && (
          <div className="text-sm text-amber-800">
            Not sent, because something is missing:
            <ul className="list-disc ml-5">
              {notReady.map((n, i) => (
                <li key={i}>
                  <b>{n.number}</b>: {n.problems.join(" ")}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {pushed > 0 && (
        <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-neutral-900">Photos</h2>
          <p className="text-xs text-neutral-500 max-w-2xl">
            Whatnot loads your photos a little after the listing is made and keeps its own copy. Check that before you delete anything: original photos can
            be deleted from storage only after the check passes. The AI cover is kept until 30 days after the item sells.
          </p>
          <div>
            <button type="button" disabled={busy != null || unverified.length === 0} onClick={checkPhotos} className="rounded-full border border-[#a83c8f] px-4 py-2 text-sm text-[#a83c8f] disabled:opacity-50">
              {busy === "verify" ? "Checking…" : unverified.length === 0 ? "All photo copies checked" : `Check Whatnot's copy of ${unverified.length} item${unverified.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </section>
      )}

      <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-neutral-500 border-b border-neutral-200">
              <th className="py-2 pl-3 pr-2 font-medium">#</th>
              <th className="py-2 pr-2 font-medium">Cover</th>
              <th className="py-2 pr-2 font-medium">Item</th>
              <th className="py-2 pr-2 font-medium text-right">Price</th>
              <th className="py-2 pr-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-neutral-200 align-top">
                <td className="py-2 pl-3 pr-2 font-mono">{r.number}</td>
                <td className="py-2 pr-2">
                  {r.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.thumb} alt="" className="h-12 w-12 rounded object-cover" />
                  ) : (
                    <div className="h-12 w-12 rounded bg-neutral-100" />
                  )}
                  <div className="text-[10px] text-neutral-500 mt-0.5">{r.coverChoice === "GENERATED" ? "AI cover" : r.coverChoice === "ORIGINAL" ? "Original" : "No cover"}</div>
                </td>
                <td className="py-2 pr-2 max-w-md">
                  <div>{r.title}</div>
                  {r.syncPending && <div className="text-xs text-amber-700">Changed since it was sent{r.syncError ? `: ${r.syncError}` : ""}</div>}
                  {r.problems.length > 0 && r.pushStatus === "NONE" && <div className="text-xs text-amber-700">{r.problems.join(" ")}</div>}
                  {r.pushStatus === "FAILED" && r.pushError && <div className="text-xs text-red-700">{r.pushError}</div>}
                  {r.pushStatus === "PUSHED" && r.copyVerified && !r.originalsDeleted && (
                    <button type="button" disabled={busy != null} onClick={() => removeOriginals(r)} className="mt-1 text-xs text-neutral-600 underline disabled:opacity-50">
                      Delete original photos
                    </button>
                  )}
                  {r.originalsDeleted && <div className="text-xs text-neutral-500">Original photos deleted</div>}
                </td>
                <td className="py-2 pr-2 text-right">{r.price != null ? `$${r.price}` : "—"}</td>
                <td className="py-2 pr-3">
                  <span className={r.pushStatus === "FAILED" ? "text-red-700" : r.pushStatus === "PUSHED" ? "text-green-700" : "text-neutral-600"}>
                    {r.status === "SOLD" ? "Sold" : (STATUS_LABEL[r.pushStatus] ?? r.pushStatus)}
                  </span>
                  {r.pushStatus === "FAILED" && (
                    <button type="button" disabled={busy != null} onClick={() => retry(r.id)} className="ml-2 text-xs text-[#a83c8f] underline disabled:opacity-50">
                      Retry
                    </button>
                  )}
                  {r.pushStatus === "PUSHED" && r.copyVerified && <div className="text-[10px] text-neutral-500">photos checked</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
