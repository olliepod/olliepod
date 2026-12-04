"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { bulkPriceAction, previewBulkPriceAction, runSyncStepAction } from "../whatnotActions";

type Preview = { id: string; number: string | null; price: number | null }[];

export default function BulkPrice({ pending, series, types }: { pending: number; series: { code: number; name: string }[]; types: { key: string; label: string }[] }) {
  const router = useRouter();
  const [seriesCode, setSeriesCode] = useState("");
  const [typeKey, setTypeKey] = useState("");
  const [mode, setMode] = useState<"set" | "adjust">("set");
  const [amount, setAmount] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filter = { seriesCode: seriesCode ? Number(seriesCode) : null, typeKey: typeKey || null };
  const n = Number(amount.replace("-", "")) * (amount.startsWith("-") ? -1 : 1);
  const valid = filter.seriesCode != null || filter.typeKey ? (mode === "set" ? Number.isInteger(n) && n >= 1 : Number.isInteger(n) && n !== 0) : false;

  const after = (p: number | null) => (p == null ? null : mode === "set" ? n : Math.min(9999, Math.max(1, p + n)));

  async function look() {
    setBusy("preview");
    setError(null);
    setMessage(null);
    const r = await previewBulkPriceAction(filter);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setPreview(r.items);
  }

  async function sendAll(): Promise<{ sent: number; held: number }> {
    const skip: string[] = [];
    let sent = 0;
    for (let guard = 0; guard < 400; guard++) {
      const s = await runSyncStepAction(skip);
      if (!s.ok) throw new Error(s.error);
      sent += s.done;
      skip.push(...s.failed.map((f) => f.itemId));
      setMessage(`Sending to Whatnot… ${sent} done`);
      if (s.remaining - skip.length <= 0 || (s.done === 0 && s.failed.length === 0)) break;
    }
    return { sent, held: skip.length };
  }

  async function apply() {
    if (!window.confirm(`Change the price of ${preview?.length ?? 0} items?`)) return;
    setBusy("apply");
    setError(null);
    setMessage(null);
    try {
      const r = await bulkPriceAction(filter, mode === "set" ? { mode, price: n } : { mode, dollars: n });
      if (!r.ok) return setError(r.error);
      const { sent, held } = await sendAll();
      setMessage(`${r.changed} price${r.changed === 1 ? "" : "s"} changed; ${sent} sent to Whatnot${held ? `, ${held} could not be changed right now (probably in a live show). They stay marked and can be sent later from here.` : "."}`);
      setPreview(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  async function sendPending() {
    setBusy("send");
    setError(null);
    setMessage(null);
    try {
      const { sent, held } = await sendAll();
      setMessage(`${sent} sent to Whatnot${held ? `, ${held} still cannot be changed` : ""}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {pending > 0 && (
        <section className="rounded-lg border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-amber-900">
            <b>{pending}</b> item{pending === 1 ? " has" : "s have"} a price or text change that Whatnot has not received.
          </span>
          <button type="button" disabled={busy != null} onClick={sendPending} className="rounded-full border border-amber-700 px-4 py-1.5 text-sm text-amber-900 disabled:opacity-50">
            {busy === "send" ? "Sending…" : "Send them now"}
          </button>
        </section>
      )}

      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-neutral-900">Bulk price change</h2>
        <div className="flex flex-wrap items-end gap-3 text-xs text-neutral-600">
          <label className="flex flex-col gap-1">
            Series
            <select value={seriesCode} onChange={(e) => { setSeriesCode(e.target.value); setPreview(null); }} className="rounded border border-neutral-300 px-2 py-1.5 text-sm">
              <option value="">Any</option>
              {series.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Item type
            <select value={typeKey} onChange={(e) => { setTypeKey(e.target.value); setPreview(null); }} className="rounded border border-neutral-300 px-2 py-1.5 text-sm">
              <option value="">Any</option>
              {types.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-xs text-neutral-600">
          <label className="flex flex-col gap-1">
            What to do
            <select value={mode} onChange={(e) => { setMode(e.target.value as "set" | "adjust"); setPreview(null); }} className="rounded border border-neutral-300 px-2 py-1.5 text-sm">
              <option value="set">Set every price to…</option>
              <option value="adjust">Add or take off dollars</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            {mode === "set" ? "Dollars" : "Dollars (e.g. -2 takes $2 off)"}
            <input value={amount} onChange={(e) => setAmount(e.target.value.replace(mode === "set" ? /\D/g : /[^\d-]/g, ""))} inputMode="numeric" className="w-28 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
          </label>
          <button type="button" disabled={busy != null || !valid} onClick={look} className="rounded-full border border-neutral-400 px-4 py-2 text-sm disabled:opacity-50">
            {busy === "preview" ? "Looking…" : "Preview"}
          </button>
        </div>

        {preview && (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-neutral-800">
              <b>{preview.length}</b> item{preview.length === 1 ? "" : "s"} would change. Sold items are never changed.
            </p>
            <ul className="max-h-56 overflow-y-auto rounded border border-neutral-200 divide-y divide-neutral-100 text-sm">
              {preview.slice(0, 200).map((p) => (
                <li key={p.id} className="flex gap-4 px-3 py-1">
                  <span className="font-mono w-16">{p.number}</span>
                  <span>
                    {p.price != null ? `$${p.price}` : "no price"} → {after(p.price) != null ? `$${after(p.price)}` : mode === "set" ? `$${n}` : "unchanged (no price)"}
                  </span>
                </li>
              ))}
            </ul>
            <div>
              <button type="button" disabled={busy != null || preview.length === 0} onClick={apply} className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
                {busy === "apply" ? "Changing…" : `Change ${preview.length} price${preview.length === 1 ? "" : "s"} and send to Whatnot`}
              </button>
            </div>
          </div>
        )}
        {message && <p className="text-sm text-neutral-800">{message}</p>}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
