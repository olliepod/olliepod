"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { restorePromptAction, savePromptAction, type Result } from "../actions";

interface Version {
  id: string;
  version: number;
  note: string | null;
  createdAt: string;
  covers: number;
  text: string;
}

export default function PromptEditor({ current, versions }: { current: { id: string; version: number; text: string }; versions: Version[] }) {
  const router = useRouter();
  const [text, setText] = useState(current.text);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = text.trim() !== current.text.trim();

  function act(fn: () => Promise<Result>) {
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        setNote("");
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
        <div className="text-xs text-neutral-500">In use: version {current.version}</div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={18} className="w-full rounded border border-neutral-300 p-3 font-mono text-xs leading-relaxed" aria-label="Catalog prompt" />
        <div className="flex flex-wrap items-center gap-3">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed (optional)" className="grow rounded border border-neutral-300 px-3 py-2 text-sm" aria-label="What changed" />
          <button type="button" disabled={pending || !changed} onClick={() => act(() => savePromptAction(text, note))} className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
            Save as version {versions[0].version + 1}
          </button>
          {changed && (
            <button type="button" onClick={() => setText(current.text)} className="text-xs text-neutral-500 underline">
              Undo my changes
            </button>
          )}
        </div>
        {result && <p role="status" className={`text-sm ${result.ok ? "text-green-800" : "text-red-700"}`}>{result.ok ? result.message : result.error}</p>}
      </section>

      <section className="rounded-lg border border-neutral-200 p-4">
        <h2 className="text-sm font-semibold text-neutral-900 mb-2">History</h2>
        <ul className="flex flex-col divide-y divide-neutral-100">
          {versions.map((v) => (
            <li key={v.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <strong>Version {v.version}</strong>
                <span className="text-xs text-neutral-500">{v.createdAt}</span>
                <span className="text-xs text-neutral-500">{v.covers} cover{v.covers === 1 ? "" : "s"}</span>
                {v.note && <span className="text-xs text-neutral-700">{v.note}</span>}
                <span className="ml-auto flex gap-3 text-xs">
                  <button type="button" onClick={() => setOpen(open === v.id ? null : v.id)} className="text-[#a83c8f] underline">
                    {open === v.id ? "Hide" : "Show"}
                  </button>
                  {v.id !== current.id && (
                    <button type="button" disabled={pending} onClick={() => confirm(`Use version ${v.version} again? It is saved as a new version.`) && act(() => restorePromptAction(v.id))} className="text-[#a83c8f] underline">
                      Use this version
                    </button>
                  )}
                </span>
              </div>
              {open === v.id && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-neutral-50 p-2 font-mono text-[11px]">{v.text}</pre>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
