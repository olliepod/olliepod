"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { readdAction } from "../../whatnotActions";

interface Unsold {
  id: string;
  number: string;
  title: string;
  price: number | null;
  status: string;
}

/** End-of-show re-add (spec Phase 3 section 4): one button adds every unsold item of a finished show to this one. */
export default function Readd({ toShowId, items }: { toShowId: string; items: Unsold[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [held, setHeld] = useState<{ id: string; number: string | null; message?: string }[]>([]);
  const [restock, setRestock] = useState<Set<string>>(new Set());

  async function go(ids: string[], restockIds: string[]) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const tally = { added: 0, restocked: 0, already: 0, failed: 0 };
    const newHeld: typeof held = [];
    const failures: string[] = [];
    try {
      for (let i = 0; i < ids.length; i += 15) {
        const r = await readdAction(toShowId, ids.slice(i, i + 15), restockIds);
        if (!r.ok) return setError(r.error);
        for (const x of r.results) {
          if (x.outcome === "no-stock") newHeld.push({ id: x.itemId, number: x.number, message: x.message });
          else if (x.outcome === "failed") {
            tally.failed++;
            failures.push(`${x.number}: ${x.message}`);
          } else tally[x.outcome]++;
        }
        setProgress({ done: Math.min(i + 15, ids.length), total: ids.length });
      }
      setHeld(newHeld);
      setRestock(new Set());
      setMessage(
        `${tally.added + tally.restocked} added to this show${tally.restocked ? ` (${tally.restocked} restocked to 1)` : ""}, ${tally.already} were already in it, ${newHeld.length} held back (0 in stock), ${tally.failed} failed.${failures.length ? ` ${failures.slice(0, 5).join(" · ")}` : ""}`,
      );
    } finally {
      setProgress(null);
      setBusy(false);
      router.refresh();
    }
  }

  if (items.length === 0) return <p className="text-sm text-neutral-500">Nothing from that show is waiting: every item in it has sold or was never added from here.</p>;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-neutral-700">
        <b>{items.length}</b> item{items.length === 1 ? "" : "s"} in that show have not sold. Each one is checked against Whatnot&rsquo;s stock first; one with 0 in stock may have sold, so it is held back
        instead of being added twice.
      </p>
      <div>
        <button type="button" disabled={busy} onClick={() => go(items.map((i) => i.id), [])} className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Adding…" : `Add all ${items.length} to this show`}
        </button>
      </div>
      {progress && (
        <div>
          <div className="h-2 rounded bg-neutral-100 overflow-hidden">
            <div className="h-full bg-[#a83c8f]" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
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
      {held.length > 0 && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-medium text-amber-900">Held back: Whatnot shows 0 in stock</p>
          <p className="text-xs text-amber-900 mb-2">If you know one of these did NOT sell, tick it to set its stock back to 1 and add it. Leave the rest.</p>
          <ul className="flex flex-col gap-1">
            {held.map((h) => (
              <li key={h.id}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={restock.has(h.id)}
                    onChange={() =>
                      setRestock((s) => {
                        const n = new Set(s);
                        if (n.has(h.id)) n.delete(h.id);
                        else n.add(h.id);
                        return n;
                      })
                    }
                  />
                  <span className="font-mono">{h.number}</span>
                </label>
              </li>
            ))}
          </ul>
          <button type="button" disabled={busy || restock.size === 0} onClick={() => go([...restock], [...restock])} className="mt-2 rounded-full border border-amber-700 px-4 py-1.5 text-sm text-amber-900 disabled:opacity-50">
            Restock {restock.size || ""} to 1 and add
          </button>
        </div>
      )}
      <ul className="max-h-64 overflow-y-auto text-sm divide-y divide-neutral-100 rounded border border-neutral-200">
        {items.map((i) => (
          <li key={i.id} className="flex gap-3 px-3 py-1.5">
            <span className="font-mono w-14">{i.number}</span>
            <span className="grow">{i.title}</span>
            <span className="text-neutral-500">{i.price != null ? `$${i.price}` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
