import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ITEM_TYPES, SERIES } from "@/lib/listing/catalog";
import { listEvergreen, showCandidates, showSummary, unsoldForShow } from "@/lib/listing/shows";
import ShowBuilder from "./ShowBuilder";
import Readd from "./Readd";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const intOrNull = (v: string) => (/^\d+$/.test(v) ? Number(v) : null);

export default async function ShowPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const show = await prisma.wnShow.findUnique({ where: { id } });
  if (!show) notFound();

  const filters = { seriesCode: intOrNull(one(sp.series)), typeKey: one(sp.type) || null, size: one(sp.size) || null, olderThanDays: intOrNull(one(sp.older)), newerThanDays: intOrNull(one(sp.newer)) };
  const finished = ["ended", "stopped", "cancelled"].includes(show.status);
  const [summary, candidates, evergreen, finishedShows] = await Promise.all([
    showSummary(id),
    showCandidates(id, filters),
    listEvergreen(),
    prisma.wnShow.findMany({ where: { status: { in: ["ended", "stopped", "cancelled"] }, id: { not: id } }, orderBy: { scheduledStartAt: "desc" }, take: 15 }),
  ]);
  const fromId = one(sp.from);
  const unsold = fromId ? await unsoldForShow(fromId) : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/listing/shows" className="text-xs text-[#a83c8f] underline">
          ← Shows
        </Link>
        <h1 className="page-title text-xl mt-1">{show.title}</h1>
        <p className="text-sm text-neutral-500 mt-1">
          {show.status}
          {show.scheduledStartAt ? ` · ${show.scheduledStartAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : ""}
          {" · "}
          <b className="text-neutral-800">{summary.itemCount}</b> item{summary.itemCount === 1 ? "" : "s"} added from here, <b className="text-neutral-800">{summary.evergreenCount}</b> divider
          {summary.evergreenCount === 1 ? "" : "s"}
        </p>
      </div>

      {finished ? (
        <p className="rounded-lg border border-neutral-200 p-4 text-sm text-neutral-600">This show has finished. Open an upcoming show to add items, and re-add the unsold ones there.</p>
      ) : (
        <>
          <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-neutral-200 p-4 text-xs text-neutral-600">
            <label className="flex flex-col gap-1">
              Series
              <select name="series" defaultValue={one(sp.series)} className="rounded border border-neutral-300 px-2 py-1.5 text-sm">
                <option value="">All</option>
                {SERIES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Type
              <select name="type" defaultValue={one(sp.type)} className="rounded border border-neutral-300 px-2 py-1.5 text-sm">
                <option value="">All</option>
                {ITEM_TYPES.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Size
              <input name="size" defaultValue={one(sp.size)} placeholder="2X, 18…" className="w-24 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="flex flex-col gap-1">
              On Whatnot at least (days)
              <input name="older" defaultValue={one(sp.older)} inputMode="numeric" className="w-20 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="flex flex-col gap-1">
              At most (days)
              <input name="newer" defaultValue={one(sp.newer)} inputMode="numeric" className="w-20 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
            </label>
            {fromId && <input type="hidden" name="from" value={fromId} />}
            <button type="submit" className="rounded-full bg-neutral-800 px-4 py-2 text-sm text-white">
              Filter
            </button>
            <Link href={`/listing/shows/${id}`} className="py-2 text-sm text-neutral-500 underline">
              Clear
            </Link>
          </form>

          <ShowBuilder
            showId={id}
            items={candidates}
            evergreenLinked={evergreen.filter((e) => e.linked).length}
            evergreenTotal={evergreen.length}
          />

          <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-neutral-900">Re-add what did not sell</h2>
            <form method="get" className="flex flex-wrap items-end gap-2 text-xs text-neutral-600">
              <label className="flex flex-col gap-1">
                From a finished show
                <select name="from" defaultValue={fromId} className="rounded border border-neutral-300 px-2 py-1.5 text-sm">
                  <option value="">Choose…</option>
                  {finishedShows.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.status})
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="rounded-full border border-neutral-400 px-4 py-2 text-sm">
                Show unsold items
              </button>
            </form>
            {fromId && <Readd toShowId={id} items={unsold} />}
          </section>
        </>
      )}
    </div>
  );
}
