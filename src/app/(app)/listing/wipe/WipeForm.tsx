"use client";

import { useActionState } from "react";
import { wipeAction, type WipeState } from "./actions";

export default function WipeForm({ phrase, total }: { phrase: string; total: number }) {
  const [state, formAction, pending] = useActionState<WipeState, FormData>(wipeAction, {});

  if (state.done) {
    return (
      <div role="status" className="rounded-lg bg-green-50 p-4 text-sm text-green-900">
        <p className="font-semibold">Done. {state.done.total} rows deleted.</p>
        <p className="mt-1">Snapshot on record: “{state.done.snapshot}”. Tell Claude Code this name so it goes in docs/DECISIONS.md.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4 rounded-lg border border-red-200 p-4">
      <h2 className="text-sm font-semibold text-red-800">Wipe the old inventory data</h2>
      <label className="flex items-start gap-2 text-sm text-neutral-800">
        <input type="checkbox" name="tookSnapshot" className="mt-1" />I took a database snapshot just now, and I can see it in my database dashboard.
      </label>
      <label className="flex flex-col gap-1 text-xs text-neutral-600">
        Snapshot name (copy it from the dashboard)
        <input name="snapshot" className="rounded border border-neutral-300 px-3 py-2 text-sm" placeholder="e.g. before-whatnot-wipe-2026-12-01" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-neutral-600">
        Type <strong>{phrase}</strong> to confirm
        <input name="phrase" autoComplete="off" className="rounded border border-neutral-300 px-3 py-2 text-sm" />
      </label>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      <button type="submit" disabled={pending || total === 0} className="self-start rounded-full bg-red-700 px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
        {pending ? "Wiping…" : total === 0 ? "Nothing to wipe" : `Delete ${total} rows`}
      </button>
    </form>
  );
}
