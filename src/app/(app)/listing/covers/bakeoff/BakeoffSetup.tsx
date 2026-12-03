"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startBakeoffAction } from "../actions";

interface Props {
  items: { id: string; label: string }[];
  picked: { id: string; reason: string }[];
  candidates: { key: string; label: string; maker: string; estCostUsd: number; priceNote: string }[];
}

export default function BakeoffSetup({ items, picked, candidates }: Props) {
  const router = useRouter();
  const [slots, setSlots] = useState<string[]>(picked.map((p) => p.id));
  const [keys, setKeys] = useState<string[]>(candidates.map((c) => c.key));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosenItems = slots.filter(Boolean);
  const total = chosenItems.length * candidates.filter((c) => keys.includes(c.key)).reduce((s, c) => s + c.estCostUsd, 0);

  if (items.length === 0) {
    return <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">Finalize a batch first: the bake-off uses numbered items with photos.</p>;
  }

  return (
    <div className="flex flex-col gap-5 max-w-3xl">
      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-neutral-900">1. Five sample items</h2>
        <p className="text-xs text-neutral-500">Picked to be hard: a print, hardware or distressing, very dark, very light, another garment type. Swap any of them.</p>
        {slots.map((id, i) => (
          <label key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-40 text-xs text-neutral-500">{picked[i]?.reason ?? "extra"}</span>
            <select
              value={id}
              onChange={(e) => setSlots((s) => s.map((x, j) => (j === i ? e.target.value : x)))}
              className="grow rounded border border-neutral-300 px-2 py-1.5"
              aria-label={`Sample item ${i + 1}`}
            >
              <option value="">(none)</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </section>

      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-neutral-900">2. Image models</h2>
        {candidates.map((c) => (
          <label key={c.key} className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={keys.includes(c.key)} onChange={(e) => setKeys((k) => (e.target.checked ? [...k, c.key] : k.filter((x) => x !== c.key)))} />
            <span>
              <strong>{c.label}</strong> <span className="text-neutral-500">· {c.maker} · about ${c.estCostUsd.toFixed(3)} a cover</span>
              <span className="block text-xs text-neutral-500">{c.priceNote}</span>
            </span>
          </label>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending || chosenItems.length === 0 || keys.length === 0}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await startBakeoffAction(chosenItems, keys);
              if (r.ok && r.id) router.push(`/listing/covers/bakeoff?id=${r.id}`);
              else if (!r.ok) setError(r.error);
            })
          }
          className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {pending ? "Starting…" : `Start: ${chosenItems.length * keys.length} covers, about $${total.toFixed(2)}`}
        </button>
        <span className="text-xs text-neutral-500">The exact charge per model shows in fal.ai → Usage (requests are tagged by model).</span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
