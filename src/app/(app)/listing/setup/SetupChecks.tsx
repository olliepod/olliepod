"use client";

import { useState } from "react";

type Check = { ok: true } | { ok: false; problem: string };
type Line = { label: string; state: "running" | "ok" | "fail" | "skipped"; detail?: string };

function loadImage(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("load failed"));
    img.src = url;
  });
}

export default function SetupChecks() {
  const [lines, setLines] = useState<Line[]>([]);
  const [running, setRunning] = useState(false);

  async function run() {
    setRunning(true);
    const out: Line[] = [
      { label: "App can reach the photo bucket", state: "running" },
      { label: "App can save and read a photo", state: "running" },
      { label: "This browser can show a stored photo", state: "running" },
      { label: "AI key works", state: "running" },
    ];
    const show = () => setLines(out.map((l) => ({ ...l })));
    show();

    let data: { access: Check; roundTrip: ({ ok: true; readUrl: string } | { ok: false; problem: string }) | null; ai: Check; aiModel: string };
    try {
      const res = await fetch("/api/listing/setup-check", { method: "POST" });
      if (!res.ok) throw new Error(`The app answered ${res.status}.`);
      data = await res.json();
    } catch (e) {
      out.forEach((l) => Object.assign(l, { state: "fail", detail: e instanceof Error ? e.message : "Could not run the check." }));
      show();
      setRunning(false);
      return;
    }

    out[3] = data.ai.ok ? { ...out[3], state: "ok", detail: `Model ${data.aiModel}` } : { ...out[3], state: "fail", detail: data.ai.problem };
    out[0] = data.access.ok ? { ...out[0], state: "ok" } : { ...out[0], state: "fail", detail: data.access.problem };
    const rt = data.roundTrip;
    if (!rt) out[1] = { ...out[1], state: "skipped", detail: "Fix the line above first." };
    else out[1] = rt.ok ? { ...out[1], state: "ok" } : { ...out[1], state: "fail", detail: rt.problem };
    show();

    if (rt?.ok) {
      try {
        await loadImage(rt.readUrl);
        out[2] = { ...out[2], state: "ok" };
      } catch {
        out[2] = { ...out[2], state: "fail", detail: "The test photo was saved but this browser could not show it." };
      }
    } else {
      out[2] = { ...out[2], state: "skipped", detail: "Needs the lines above to pass first." };
    }
    show();
    setRunning(false);
  }

  const icon = (s: Line["state"]) => (s === "ok" ? "✓" : s === "fail" ? "✗" : s === "running" ? "…" : "–");
  const color = (s: Line["state"]) => (s === "ok" ? "text-green-700" : s === "fail" ? "text-red-700" : "text-neutral-500");

  return (
    <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold text-neutral-900">Live checks</h2>
        <p className="text-xs text-neutral-500 mt-1">Run this on the phone you upload from. It saves one tiny test image in the bucket (always the same file) and costs nothing.</p>
      </div>
      <button type="button" onClick={run} disabled={running} className="self-start rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
        {running ? "Checking…" : "Run checks"}
      </button>
      {lines.length > 0 && (
        <ul className="flex flex-col gap-2" role="status">
          {lines.map((l) => (
            <li key={l.label} className="text-sm">
              <span className={`${color(l.state)} font-semibold`}>{icon(l.state)}</span> <span className="text-neutral-900">{l.label}</span>
              {l.detail && <div className={`text-xs pl-5 ${color(l.state)}`}>{l.detail}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
