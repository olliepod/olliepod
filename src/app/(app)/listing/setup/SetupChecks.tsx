"use client";

import { useState } from "react";

type Check = { ok: true } | { ok: false; problem: string };
type Line = { label: string; state: "running" | "ok" | "fail" | "skipped"; detail?: string };

function tinyJpeg(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 8;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#a83c8f";
    ctx.fillRect(0, 0, 8, 8);
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not make a test image."))), "image/jpeg", 0.8));
}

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
      { label: "Server can reach photo storage", state: "running" },
      { label: "This browser can upload a photo", state: "running" },
      { label: "This browser can show a stored photo", state: "running" },
      { label: "AI key works", state: "running" },
    ];
    const show = () => setLines(out.map((l) => ({ ...l })));
    show();

    let data: { storage: Check; ai: Check; aiModel: string; urls: { uploadUrl: string; readUrl: string } | null };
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
    if (!data.storage.ok || !data.urls) {
      out[0] = { ...out[0], state: "fail", detail: data.storage.ok ? "No test link." : data.storage.problem };
      out[1] = { ...out[1], state: "skipped", detail: "Fix the server check first." };
      out[2] = { ...out[2], state: "skipped", detail: "Fix the server check first." };
      show();
      setRunning(false);
      return;
    }
    out[0] = { ...out[0], state: "ok" };
    show();

    try {
      const put = await fetch(data.urls.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: await tinyJpeg() });
      out[1] = put.ok ? { ...out[1], state: "ok" } : { ...out[1], state: "fail", detail: `Backblaze answered ${put.status}. Check that the key is allowed to write to this bucket.` };
    } catch {
      out[1] = {
        ...out[1],
        state: "fail",
        detail: "Blocked before it reached Backblaze. The bucket needs a CORS rule that lets this site upload (S3 PUT from this site's address).",
      };
    }
    show();

    if (out[1].state === "ok") {
      try {
        await loadImage(data.urls.readUrl);
        out[2] = { ...out[2], state: "ok" };
      } catch {
        out[2] = { ...out[2], state: "fail", detail: "The test photo uploaded but could not be shown." };
      }
    } else {
      out[2] = { ...out[2], state: "skipped", detail: "Needs a working upload first." };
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
        <p className="text-xs text-neutral-500 mt-1">Run this on the phone you upload from. It stores one tiny test image in the bucket (always the same file) and costs nothing.</p>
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
