"use client";

import { useState } from "react";
import { barcodeToNumberAction, previewAction, applyAction } from "./actions";
import type { PreviewRow } from "@/lib/listing/measure";

const FIELD_LABELS: Record<string, string> = { ptp: "PTP", waist: "Waist", hips: "Hips", length: "Length", ringSize: "Ring size" };

export default function MeasurementsForm() {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // A scanner types the barcode ID and presses Enter: swap the ID for the item's number.
  async function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter") return;
    const el = e.currentTarget;
    const before = el.value.slice(0, el.selectionStart);
    const lineStart = before.lastIndexOf("\n") + 1;
    const lastToken = before.slice(lineStart).trim().split(/\s+/).pop() ?? "";
    if (!/^OP\d{6}$/i.test(lastToken)) return;
    e.preventDefault();
    const number = await barcodeToNumberAction(lastToken);
    const replacement = number ?? lastToken;
    const start = before.lastIndexOf(lastToken);
    setText(el.value.slice(0, start) + replacement + " " + el.value.slice(el.selectionStart));
    if (!number) setMessage({ kind: "error", text: `${lastToken} is not an unsold numbered item.` });
  }

  async function preview() {
    setBusy(true);
    setMessage(null);
    const r = await previewAction(text);
    setBusy(false);
    if (r.ok) setRows(r.rows);
    else setMessage({ kind: "error", text: r.error });
  }

  async function confirm() {
    if (!rows) return;
    setBusy(true);
    const ok = rows.filter((r) => r.status === "ok" && r.itemId).map((r) => ({ itemId: r.itemId!, fields: r.fields }));
    const r = await applyAction(ok);
    setBusy(false);
    if (r.ok) {
      setMessage({ kind: "ok", text: `Updated ${r.updated} item${r.updated === 1 ? "" : "s"}.` });
      setRows(null);
      setText("");
    } else setMessage({ kind: "error", text: r.error });
  }

  const okCount = rows?.filter((r) => r.status === "ok").length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setRows(null);
        }}
        onKeyDown={onKeyDown}
        rows={6}
        placeholder="503 PTP 24 length 30. 412 PTP 22 waist 20 length 26."
        className="w-full rounded-lg border border-neutral-300 p-3 text-base"
      />
      <div className="flex gap-3">
        <button type="button" disabled={busy || !text.trim()} onClick={preview} className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy && !rows ? "Reading…" : "Preview"}
        </button>
      </div>

      {message && <p role="status" className={`rounded-lg px-4 py-2 text-sm ${message.kind === "error" ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800"}`}>{message.text}</p>}

      {rows && (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-lg border border-neutral-200">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-neutral-500 border-b border-neutral-200">
                  <th className="py-2 pl-3 pr-3 font-medium">Item</th>
                  <th className="py-2 pr-3 font-medium">Current title</th>
                  <th className="py-2 pr-3 font-medium">Parsed</th>
                  <th className="py-2 pr-3 font-medium">New title</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.index} className={`border-t border-neutral-200 align-top ${r.status === "flagged" ? "bg-amber-50" : ""}`}>
                    <td className="py-2 pl-3 pr-3 font-medium">{r.number ?? r.rawNumber ?? "?"}</td>
                    <td className="py-2 pr-3 text-neutral-600">{r.currentTitle ?? "—"}</td>
                    <td className="py-2 pr-3">
                      {Object.entries(r.fields).map(([k, v]) => (
                        <div key={k}>
                          {FIELD_LABELS[k]} {v}
                        </div>
                      ))}
                      {r.warnings.map((w) => (
                        <div key={w} className="text-xs text-amber-800">
                          {w}
                        </div>
                      ))}
                    </td>
                    <td className="py-2 pr-3">{r.status === "ok" ? r.newTitle : <span className="text-amber-800">Skipped</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" disabled={busy || okCount === 0} onClick={confirm} className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
              Confirm {okCount} update{okCount === 1 ? "" : "s"}
            </button>
            {rows.length > okCount && <span className="text-xs text-amber-800">{rows.length - okCount} skipped. Fix the notes and preview again.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
