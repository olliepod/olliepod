"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { addEvergreenToShowAction, addToShowAction, runSyncStepAction, setPriceAction } from "../../whatnotActions";

export interface BuilderItem {
  id: string;
  number: string;
  title: string;
  seriesCode: number | null;
  size: string | null;
  price: number | null;
  daysListed: number | null;
  inShow: boolean;
  syncPending: boolean;
}

const CLEARANCE = 2;

export default function ShowBuilder({ showId, items, evergreenLinked, evergreenTotal }: { showId: string; items: BuilderItem[]; evergreenLinked: number; evergreenTotal: number }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [price, setPrice] = useState("");

  const addable = useMemo(() => items.filter((i) => !i.inShow), [items]);
  const selectedItems = items.filter((i) => selected.has(i.id));
  const alreadyIn = selectedItems.filter((i) => i.inShow).length;

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function add() {
    // An item already in the show is skipped, never added twice.
    const ids = selectedItems.filter((i) => !i.inShow).map((i) => i.id);
    if (ids.length === 0) return;
    setBusy("add");
    setError(null);
    setMessage(null);
    const counts = { added: 0, already: 0, skipped: 0, failed: 0 };
    const problems: string[] = [];
    try {
      for (let i = 0; i < ids.length; i += 20) {
        const r = await addToShowAction(showId, ids.slice(i, i + 20));
        if (!r.ok) return setError(r.error);
        for (const x of r.results) {
          counts[x.outcome]++;
          if (x.outcome === "failed" || x.outcome === "skipped") problems.push(`${x.number}: ${x.message}`);
        }
        setMessage(`Added ${counts.added} of ${ids.length}…`);
      }
      setMessage(`Added ${counts.added} to the show${counts.already ? `, ${counts.already} were already in it` : ""}.${problems.length ? ` Not added: ${problems.slice(0, 6).join(" · ")}` : ""}`);
      setSelected(new Set());
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  async function reprice(newPrice: number) {
    const ids = selectedItems.map((i) => i.id);
    if (ids.length === 0) return;
    setBusy("price");
    setError(null);
    setMessage(null);
    try {
      const r = await setPriceAction(showId, ids, newPrice);
      if (!r.ok) return setError(r.error);
      // Send the new prices to Whatnot right away, a few at a time.
      const skip: string[] = [];
      let sent = 0;
      for (let guard = 0; guard < 200; guard++) {
        const s = await runSyncStepAction(skip);
        if (!s.ok) return setError(s.error);
        sent += s.done;
        skip.push(...s.failed.map((f) => f.itemId));
        setMessage(`Price set to $${newPrice} for ${r.changed}. Sent ${sent} to Whatnot…`);
        if (s.remaining - skip.length <= 0 || (s.done === 0 && s.failed.length === 0)) break;
      }
      setMessage(`Price set to $${newPrice} for ${r.changed} item${r.changed === 1 ? "" : "s"}; ${sent} sent to Whatnot${skip.length ? `, ${skip.length} could not be changed right now (they stay marked as changed)` : ""}.`);
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  async function evergreen() {
    setBusy("evergreen");
    setError(null);
    setMessage(null);
    const r = await addEvergreenToShowAction(showId);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    const by = (o: string) => r.results.filter((x) => x.outcome === o).length;
    const bad = r.results.filter((x) => x.outcome === "failed");
    setMessage(`Dividers: ${by("added")} added, ${by("already")} already in the show.${bad.length ? ` Failed: ${bad.map((b) => `${b.slot} (${b.message})`).join(" · ")}` : ""}`);
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 p-3">
        <button type="button" onClick={() => setSelected(new Set(addable.map((i) => i.id)))} className="rounded-full border border-neutral-400 px-3 py-1.5 text-sm">
          Select all {addable.length} not in the show
        </button>
        <button type="button" onClick={() => setSelected(new Set())} className="rounded-full border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600">
          Clear
        </button>
        <span className="text-sm text-neutral-600">{selected.size} selected</span>
        <button type="button" disabled={busy != null || selectedItems.filter((i) => !i.inShow).length === 0} onClick={add} className="rounded-full bg-[#a83c8f] px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          {busy === "add" ? "Adding…" : `Add ${selectedItems.filter((i) => !i.inShow).length} to this show`}
        </button>
        <span className="mx-1 h-5 w-px bg-neutral-300" />
        <button type="button" disabled={busy != null || selected.size === 0} onClick={() => reprice(CLEARANCE)} className="rounded-full border border-amber-600 px-3 py-1.5 text-sm text-amber-800 disabled:opacity-50">
          Set selected to ${CLEARANCE} clearance
        </button>
        <input value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="$" aria-label="Price in dollars" className="w-16 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
        <button type="button" disabled={busy != null || selected.size === 0 || !price} onClick={() => reprice(Number(price))} className="rounded-full border border-neutral-400 px-3 py-1.5 text-sm disabled:opacity-50">
          Set price
        </button>
      </div>
      {alreadyIn > 0 && <p className="text-xs text-amber-700">{alreadyIn} selected item{alreadyIn === 1 ? " is" : "s are"} already in this show and will be skipped.</p>}
      {message && <p className="text-sm text-neutral-800">{message}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 p-3 text-sm">
        <span className="text-neutral-700">
          Dividers and 000A: <b>{evergreenLinked}</b> of {evergreenTotal} linked.{" "}
          <a href="/listing/evergreen" className="text-[#a83c8f] underline">
            Set up
          </a>
        </span>
        <button type="button" disabled={busy != null || evergreenLinked === 0} onClick={evergreen} className="rounded-full border border-[#a83c8f] px-4 py-1.5 text-sm text-[#a83c8f] disabled:opacity-50">
          {busy === "evergreen" ? "Adding…" : "Add dividers and 000A to this show"}
        </button>
      </div>

      <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-neutral-500 border-b border-neutral-200">
              <th className="py-2 pl-3 pr-2 w-8" />
              <th className="py-2 pr-2 font-medium">#</th>
              <th className="py-2 pr-2 font-medium">Item</th>
              <th className="py-2 pr-2 font-medium">Size</th>
              <th className="py-2 pr-2 font-medium text-right">Price</th>
              <th className="py-2 pr-3 font-medium text-right">Days on Whatnot</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 pl-3 text-neutral-500">
                  No sent items match. Send a batch to Whatnot first, or clear the filters.
                </td>
              </tr>
            )}
            {items.map((i) => (
              <tr key={i.id} className={`border-t border-neutral-200 ${i.inShow ? "bg-neutral-50 text-neutral-500" : ""}`}>
                <td className="py-2 pl-3 pr-2">
                  <input type="checkbox" checked={selected.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Select ${i.number}`} />
                </td>
                <td className="py-2 pr-2 font-mono">{i.number}</td>
                <td className="py-2 pr-2">
                  {i.title}
                  {i.inShow && <span className="ml-2 rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] uppercase text-neutral-600">already in this show</span>}
                  {i.syncPending && <span className="ml-2 text-xs text-amber-700">price or text change not sent yet</span>}
                </td>
                <td className="py-2 pr-2">{i.size ?? ""}</td>
                <td className="py-2 pr-2 text-right">{i.price != null ? `$${i.price}` : "—"}</td>
                <td className="py-2 pr-3 text-right">{i.daysListed ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
