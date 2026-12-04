import Link from "next/link";
import { listShows } from "@/lib/listing/shows";
import RefreshShows from "./RefreshShows";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function ShowsPage() {
  const shows = await listShows();
  const upcoming = shows.filter((s) => !["ended", "stopped", "cancelled"].includes(s.status));
  const finished = shows.filter((s) => ["ended", "stopped", "cancelled"].includes(s.status));
  const fmt = (d: Date | null) => (d ? d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "no start time");

  const list = (rows: typeof shows) => (
    <ul className="flex flex-col divide-y divide-neutral-100">
      {rows.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div>
            <Link href={`/listing/shows/${s.id}`} className="text-[#a83c8f] underline">
              {s.title}
            </Link>
            <div className="text-xs text-neutral-500">
              {fmt(s.scheduledStartAt)} · {s.status}
              {s.visibility === "private" ? " · private" : ""}
            </div>
          </div>
          <span className="text-xs text-neutral-500">{s._count.items} in the lineup</span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Shows</h1>
        <p className="text-sm text-neutral-500 mt-1">Pick a show to build its lineup from your numbered items, add the dividers, or re-add what did not sell last time.</p>
      </div>
      <RefreshShows hasShows={shows.length > 0} />
      <section className="rounded-lg border border-neutral-200 p-4">
        <h2 className="text-sm font-semibold text-neutral-900 mb-2">Upcoming and live</h2>
        {upcoming.length ? list(upcoming) : <p className="text-sm text-neutral-500">None yet. Press &ldquo;Get shows from Whatnot&rdquo;.</p>}
      </section>
      {finished.length > 0 && (
        <section className="rounded-lg border border-neutral-200 p-4">
          <h2 className="text-sm font-semibold text-neutral-900 mb-2">Finished</h2>
          {list(finished)}
        </section>
      )}
    </div>
  );
}
