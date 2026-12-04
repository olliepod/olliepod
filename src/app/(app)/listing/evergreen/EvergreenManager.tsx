"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { findEvergreenAction, linkEvergreenAction, reupAction, unlinkEvergreenAction } from "../whatnotActions";

interface Slot {
  slot: string;
  label: string;
  kind: string;
  linked: { id: string; title: string } | null;
}

interface Found {
  id: string;
  title: string;
  slot: string | null;
}

export default function EvergreenManager({ slots }: { slots: Slot[] }) {
  const router = useRouter();
  const [found, setFound] = useState<Found[] | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});

  async function look() {
    setBusy("look");
    setError(null);
    setMessage(null);
    const r = await findEvergreenAction(search);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setFound(r.found);
    setMessage(`Found ${r.found.length} possible listing${r.found.length === 1 ? "" : "s"} in Whatnot.`);
  }

  async function link(slot: string, productId: string) {
    setBusy(slot);
    setError(null);
    setMessage(null);
    const r = await linkEvergreenAction(slot, productId);
    setBusy(null);
    if (!r.ok) return setError(`${slot}: ${r.error}`);
    setMessage(`${slot} linked.`);
    router.refresh();
  }

  async function unlink(slot: string) {
    setBusy(slot);
    await unlinkEvergreenAction(slot);
    setBusy(null);
    router.refresh();
  }

  async function reup() {
    setBusy("reup");
    setError(null);
    setMessage(null);
    const r = await reupAction();
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setMessage(`000A is back to ${r.quantity} in stock.`);
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-neutral-900">Find them in Whatnot</h2>
        <p className="text-xs text-neutral-500">
          Looks through your Whatnot listings for ones whose title starts with 000, 100 … 900 or 000A. It reads about 100 pages, so it takes up to half a minute.
          Add a word (such as &ldquo;divider&rdquo;) to also list titles that contain it.
        </p>
        <div className="flex flex-wrap gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="optional word" className="w-48 rounded border border-neutral-300 px-3 py-2 text-sm" />
          <button type="button" disabled={busy != null} onClick={look} className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy === "look" ? "Looking…" : "Find my dividers"}
          </button>
        </div>
      </section>

      {message && <p className="text-sm text-neutral-800">{message}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      <ul className="flex flex-col divide-y divide-neutral-100 rounded-lg border border-neutral-200">
        {slots.map((s) => {
          const options = (found ?? []).filter((f) => f.slot === s.slot || f.slot === null);
          return (
            <li key={s.slot} className="flex flex-col gap-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold">{s.slot}</span> <span className="text-sm text-neutral-700">{s.label.replace(/^\S+ /, "")}</span>
                </div>
                {s.linked ? (
                  <div className="flex items-center gap-3 text-sm">
                    <span className="text-green-700">Linked: {s.linked.title}</span>
                    <button type="button" disabled={busy != null} onClick={() => unlink(s.slot)} className="text-xs text-neutral-600 underline">
                      Unlink
                    </button>
                    {s.slot === "000A" && (
                      <button type="button" disabled={busy != null} onClick={reup} className="rounded-full border border-[#a83c8f] px-3 py-1 text-xs text-[#a83c8f] disabled:opacity-50">
                        {busy === "reup" ? "Setting…" : "Re-up to 1000"}
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-neutral-500">Not linked</span>
                )}
              </div>
              {!s.linked && (
                <div className="flex flex-wrap items-center gap-2">
                  {options.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => e.target.value && link(s.slot, e.target.value)}
                      disabled={busy != null}
                      className="max-w-xs rounded border border-neutral-300 px-2 py-1.5 text-sm"
                      aria-label={`Listing for ${s.slot}`}
                    >
                      <option value="">Choose a listing…</option>
                      {options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.title.slice(0, 70)}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    value={typed[s.slot] ?? ""}
                    onChange={(e) => setTyped((t) => ({ ...t, [s.slot]: e.target.value.replace(/\D/g, "") }))}
                    placeholder="or paste Whatnot product id"
                    inputMode="numeric"
                    className="w-52 rounded border border-neutral-300 px-2 py-1.5 text-sm"
                  />
                  <button type="button" disabled={busy != null || !typed[s.slot]} onClick={() => link(s.slot, typed[s.slot])} className="rounded-full border border-neutral-400 px-3 py-1.5 text-sm disabled:opacity-50">
                    Link
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
