"use client";

import { useState } from "react";

/** "Reprint one" (spec Phase 2 section 2): by item number or barcode ID. Opens the label PDF in a new tab. */
export default function ReprintOne() {
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reprint(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setError(null);
    setBusy(true);
    // Open the tab during the click, so popup blockers allow it; fill it once the PDF is ready.
    const tab = window.open("", "_blank");
    try {
      const res = await fetch(`/api/listing/labels/reprint?${new URLSearchParams({ q })}`);
      if (!res.ok) {
        tab?.close();
        setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Could not make the label (${res.status}).`);
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch {
      tab?.close();
      setError("No connection to OlliePod.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={reprint} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Item number or barcode ID"
          placeholder="501, 501A or OP000123"
          autoComplete="off"
          className="w-48 rounded border border-neutral-300 px-3 py-2 text-sm font-mono"
        />
        <button type="submit" disabled={busy || !q.trim()} className="rounded-full bg-[#a83c8f] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Making…" : "Reprint one"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
