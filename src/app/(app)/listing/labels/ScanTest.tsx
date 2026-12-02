"use client";

import { useEffect, useRef, useState } from "react";
import type { ScanResult } from "@/lib/labels/server";
import { lookupScanAction } from "./actions";

type Row = ScanResult & { at: string; key: number };

/**
 * Scan test box (spec Phase 2 section 5). Focus it, scan a label: the scanner types the code and
 * presses Enter (some send Tab). Shows what was read, the matching item and pass or fail.
 */
export default function ScanTest() {
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const counter = useRef(0);

  useEffect(() => input.current?.focus(), []);

  async function submit(value: string) {
    if (!value) return;
    setBusy(true);
    const r = await lookupScanAction(value);
    setRows((prev) => [{ ...r, at: new Date().toLocaleTimeString(), key: counter.current++ }, ...prev].slice(0, 10));
    setBusy(false);
    input.current?.focus();
  }

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={input}
        aria-label="Scan a label here"
        placeholder="Click here, then scan a label"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="w-full rounded-lg border-2 border-[#a83c8f] px-3 py-3 font-mono text-lg"
        onKeyDown={(e) => {
          if (e.key === "Enter" || (e.key === "Tab" && e.currentTarget.value)) {
            e.preventDefault();
            const v = e.currentTarget.value;
            e.currentTarget.value = "";
            void submit(v);
          }
        }}
      />
      {busy && <p className="text-xs text-neutral-500">Looking it up…</p>}
      {rows.length > 0 && (
        <ul className="flex flex-col gap-2" aria-live="polite">
          {rows.map((r) => (
            <li key={r.key} className={`rounded-lg px-3 py-2 text-sm ${r.pass ? "bg-green-50 text-green-900" : "bg-red-50 text-red-800"}`}>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <strong>{r.pass ? "PASS" : "FAIL"}</strong>
                <span className="font-mono text-xs">read: {r.read || "(nothing)"}</span>
                <span className="text-xs text-neutral-500">{r.at}</span>
              </div>
              <div className="mt-0.5">
                {r.pass
                  ? r.kind === "calibration"
                    ? `Calibration label ${r.sample}: the scanner reads these labels correctly.`
                    : `Item ${r.number}${r.title ? `: ${r.title}` : ""} · batch ${r.batch} · ${r.status.toLowerCase()}`
                  : r.reason}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
