"use client";

import { useState } from "react";
import { whatnotSetupCheckAction, type WhatnotSetupResult } from "../whatnotActions";

export default function WhatnotChecks() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<WhatnotSetupResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setRunning(true);
    setError(null);
    setResult(null);
    const r = await whatnotSetupCheckAction();
    setRunning(false);
    if (r.ok) setResult({ shipping: r.shipping, photos: r.photos });
    else setError(r.error);
  }

  const line = (ok: boolean, skipped: boolean, label: string, detail?: string) => (
    <li className="text-sm">
      <span className={`${ok ? "text-green-700" : skipped ? "text-neutral-500" : "text-red-700"} font-semibold`}>{ok ? "✓" : skipped ? "–" : "✗"}</span>{" "}
      <span className="text-neutral-900">{label}</span>
      {detail && <div className={`text-xs pl-5 ${ok ? "text-neutral-500" : skipped ? "text-neutral-500" : "text-red-700"}`}>{detail}</div>}
    </li>
  );

  return (
    <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold text-neutral-900">Whatnot checks</h2>
        <p className="text-xs text-neutral-500 mt-1">
          Run this once before your first send. It finds your &ldquo;Reduced&rdquo; shipping profile, then makes one throwaway test listing with a tiny photo to prove Whatnot can load
          photos from your storage, and deletes it a few seconds later. The test listing is never published and never put in a show.
        </p>
      </div>
      <button type="button" onClick={run} disabled={running} className="self-start rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
        {running ? "Checking (up to 30 seconds)…" : "Run Whatnot checks"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {result && (
        <ul className="flex flex-col gap-2" role="status">
          {line(result.shipping.ok, false, 'Shipping profile "Reduced" found', result.shipping.ok ? undefined : result.shipping.problem)}
          {line(
            result.photos.ok,
            "skipped" in result.photos,
            "Whatnot can load photos from your storage",
            result.photos.ok ? `Loaded in about ${result.photos.seconds} second${result.photos.seconds === 1 ? "" : "s"} and kept on ${result.photos.host}.` : result.photos.problem,
          )}
        </ul>
      )}
    </section>
  );
}
