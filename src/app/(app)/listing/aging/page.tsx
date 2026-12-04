import Link from "next/link";
import { agingItems } from "@/lib/listing/shows";
import { getSettings } from "@/lib/listing/server";
import { SERIES } from "@/lib/listing/catalog";
import AgingDays from "./AgingDays";

export const dynamic = "force-dynamic";

export default async function AgingPage({ searchParams }: { searchParams: Promise<{ series?: string }> }) {
  const sp = await searchParams;
  const settings = await getSettings();
  const seriesCode = sp.series && /^\d+$/.test(sp.series) ? Number(sp.series) : null;
  const items = await agingItems(settings.agingDays, seriesCode);
  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Aging list</h1>
        <p className="text-sm text-neutral-500 mt-1">Items that have been on Whatnot a long time without selling: good candidates for a discount.</p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <AgingDays days={settings.agingDays} />
        <form method="get" className="flex items-end gap-2 text-xs text-neutral-600">
          <label className="flex flex-col gap-1">
            Series
            <select name="series" defaultValue={sp.series ?? ""} className="rounded border border-neutral-300 px-2 py-1.5 text-sm">
              <option value="">All</option>
              {SERIES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} {s.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="rounded-full border border-neutral-400 px-4 py-1.5 text-sm">
            Filter
          </button>
        </form>
      </div>
      <p className="text-sm text-neutral-700">
        <b>{items.length}</b> item{items.length === 1 ? "" : "s"} unsold after {settings.agingDays} days. To discount them, use the{" "}
        <Link href="/listing/prices" className="text-[#a83c8f] underline">
          price tools
        </Link>{" "}
        or select them in a show&rsquo;s item list (filter &ldquo;On Whatnot at least {settings.agingDays} days&rdquo;).
      </p>
      <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-neutral-500 border-b border-neutral-200">
              <th className="py-2 pl-3 pr-2 font-medium">#</th>
              <th className="py-2 pr-2 font-medium">Item</th>
              <th className="py-2 pr-2 font-medium text-right">Price</th>
              <th className="py-2 pr-2 font-medium text-right">Days listed</th>
              <th className="py-2 pr-3 font-medium text-right">Shows</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 pl-3 text-neutral-500">
                  Nothing is that old yet.
                </td>
              </tr>
            )}
            {items.map((i) => (
              <tr key={i.id} className="border-t border-neutral-200">
                <td className="py-2 pl-3 pr-2 font-mono">{i.number}</td>
                <td className="py-2 pr-2">{i.title}</td>
                <td className="py-2 pr-2 text-right">{i.price != null ? `$${i.price}` : "—"}</td>
                <td className="py-2 pr-2 text-right">{i.daysListed}</td>
                <td className="py-2 pr-3 text-right">{i.shows}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
