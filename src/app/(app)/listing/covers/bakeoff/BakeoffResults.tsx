"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { CandidateSummary } from "@/lib/covers/server";
import { colorVerdict } from "@/lib/covers/verdict";
import { chooseWinnerAction, rateCoverAction } from "../actions";
import { useCoverPolling } from "../useCoverPolling";

export interface ResultCell {
  id: string;
  itemId: string;
  candidateKey: string;
  status: string;
  url: string;
  seconds: number | null;
  deltaE: number | null;
  rating: number | null;
  error: string | null;
}

interface Props {
  bakeoffId: string;
  winnerKey: string | null;
  createdAt: string;
  items: { id: string; number: string; title: string; url: string }[];
  candidates: { key: string; label: string; maker: string }[];
  cells: ResultCell[];
  summary: CandidateSummary[];
}

const VERDICT = { close: "colour close", check: "check colour", shifted: "colour shifted", unknown: "" } as const;

export default function BakeoffResults({ bakeoffId, winnerKey, createdAt, items, candidates, cells, summary }: Props) {
  const router = useRouter();
  const open = cells.filter((c) => c.status === "QUEUED" || c.status === "RUNNING").map((c) => c.id);
  const { error } = useCoverPolling(open);
  const [ratings, setRatings] = useState<Record<string, number | null>>(Object.fromEntries(cells.map((c) => [c.id, c.rating])));
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const done = cells.length - open.length;

  function rate(id: string, value: number) {
    const next = ratings[id] === value ? null : value;
    setRatings((r) => ({ ...r, [id]: next }));
    void rateCoverAction(id, next).then(() => router.refresh());
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>
          Started {createdAt} · {done} of {cells.length} covers finished
        </span>
        {open.length > 0 && <span className="text-xs text-neutral-500">Working… this page updates by itself; you can leave and come back.</span>}
        <Link href="/listing/covers/bakeoff?new=1" className="ml-auto text-xs text-[#a83c8f] underline">
          Start a new bake-off
        </Link>
      </div>
      {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <table className="border-collapse">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-[#fffbfa] p-2 text-left text-xs font-medium text-neutral-500">Model</th>
              {items.map((i) => (
                <th key={i.id} className="p-2 text-left align-bottom">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {i.url ? <img src={i.url} alt={`Original ${i.number}`} className="h-36 w-36 rounded object-cover" /> : <div className="h-36 w-36 rounded bg-neutral-100" />}
                  <div className="mt-1 w-36 truncate text-xs font-normal text-neutral-600" title={i.title}>
                    Original: {i.title || i.number}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {candidates.map((cand) => (
              <tr key={cand.key} className={`border-t border-neutral-200 ${winnerKey === cand.key ? "bg-green-50" : ""}`}>
                <th className="sticky left-0 z-10 bg-[#fffbfa] p-2 text-left align-top text-sm font-semibold">
                  {cand.label}
                  <div className="text-xs font-normal text-neutral-500">{cand.maker}</div>
                  {winnerKey === cand.key && <div className="text-xs font-normal text-green-800">In use</div>}
                </th>
                {items.map((it) => {
                  const c = cells.find((x) => x.itemId === it.id && x.candidateKey === cand.key);
                  if (!c) return <td key={it.id} />;
                  return (
                    <td key={it.id} className="p-2 align-top">
                      {c.status === "READY" && c.url ? (
                        <a href={c.url} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={c.url} alt={`${cand.label} cover for ${it.number}`} className="h-36 w-36 rounded object-cover" />
                        </a>
                      ) : (
                        <div className={`flex h-36 w-36 items-center justify-center rounded p-2 text-center text-xs ${c.status === "FAILED" ? "bg-red-50 text-red-700" : "bg-neutral-100 text-neutral-500"}`}>
                          {c.status === "FAILED" ? c.error ?? "Failed" : c.status === "RUNNING" ? "Making…" : "Waiting…"}
                        </div>
                      )}
                      {c.status === "READY" && (
                        <div className="mt-1 w-36 text-[11px] text-neutral-500">
                          {c.seconds != null && `${c.seconds} s`}
                          {VERDICT[colorVerdict(c.deltaE)] && ` · ${VERDICT[colorVerdict(c.deltaE)]}`}
                          <div className="mt-0.5 flex gap-0.5" role="group" aria-label={`Rate ${cand.label} for ${it.number}`}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => rate(c.id, n)}
                                aria-pressed={(ratings[c.id] ?? 0) >= n}
                                aria-label={`${n} of 5`}
                                className={`h-5 w-5 rounded text-[11px] ${(ratings[c.id] ?? 0) >= n ? "bg-[#a83c8f] text-white" : "bg-neutral-100 text-neutral-500"}`}
                              >
                                {n}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="rounded-lg border border-neutral-200 p-4">
        <h2 className="text-sm font-semibold text-neutral-900 mb-2">Scores</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-neutral-500 border-b border-neutral-200">
                <th className="py-1.5 pr-3 font-medium">Model</th>
                <th className="py-1.5 pr-3 font-medium">Your rating</th>
                <th className="py-1.5 pr-3 font-medium">Colour check (lower is closer)</th>
                <th className="py-1.5 pr-3 font-medium">Time per cover</th>
                <th className="py-1.5 pr-3 font-medium">Cost per cover</th>
                <th className="py-1.5 pr-3 font-medium">Done</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {summary.map((s) => {
                const cand = candidates.find((c) => c.key === s.key);
                return (
                  <tr key={s.key} className={`border-t border-neutral-100 ${winnerKey === s.key ? "bg-green-50" : ""}`}>
                    <td className="py-1.5 pr-3 font-medium">{cand?.label}</td>
                    <td className="py-1.5 pr-3">{s.avgRating != null ? `${s.avgRating} / 5 (${s.rated} rated)` : "—"}</td>
                    <td className="py-1.5 pr-3">{s.avgDeltaE != null ? `${s.avgDeltaE} (${colorVerdict(s.avgDeltaE)})` : "—"}</td>
                    <td className="py-1.5 pr-3">{s.avgSeconds != null ? `${s.avgSeconds} s` : "—"}</td>
                    <td className="py-1.5 pr-3">about ${s.estCostUsd.toFixed(3)}</td>
                    <td className="py-1.5 pr-3">
                      {s.ready} ready{s.failed ? `, ${s.failed} failed` : ""}
                      {s.pending ? `, ${s.pending} working` : ""}
                    </td>
                    <td className="py-1.5 text-right">
                      {winnerKey === s.key ? (
                        <span className="text-xs text-green-800">In use</span>
                      ) : (
                        <button
                          type="button"
                          disabled={pending || s.ready === 0}
                          onClick={() =>
                            confirm(`Use ${cand?.label} for every cover from now on?`) &&
                            start(async () => {
                              const r = await chooseWinnerAction(bakeoffId, s.key);
                              setMessage(r.ok ? `${cand?.label} is now used for every cover.` : r.error);
                              router.refresh();
                            })
                          }
                          className="rounded-full border border-[#a83c8f] px-3 py-1 text-xs text-[#a83c8f] disabled:opacity-40"
                        >
                          Use this one
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-neutral-500">
          Cost is the published price per cover (estimated for the OpenAI models); the exact charge per model is in fal.ai →
          Usage. The colour check compares the middle of the original photo with the cover: a hint, not a verdict.
        </p>
        {message && <p role="status" className="mt-2 text-sm text-green-800">{message}</p>}
      </section>
    </div>
  );
}
