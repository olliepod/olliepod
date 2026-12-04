import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { ITEM_TYPES, SERIES } from "@/lib/listing/catalog";
import BulkPrice from "./BulkPrice";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export default async function PricesPage() {
  const pending = await prisma.wnItem.count({ where: { whatnotSyncPending: true, whatnotProductId: { not: null }, status: { notIn: ["SOLD", "DELETED"] } } });
  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Prices</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Change prices for a whole series or item type at once. Prices are whole dollars. To mark single items down to $2, use a show&rsquo;s item list.
        </p>
      </div>
      <BulkPrice
        pending={pending}
        series={SERIES.map((s) => ({ code: s.code, name: s.name }))}
        types={ITEM_TYPES.map((t) => ({ key: t.key, label: t.label }))}
      />
    </div>
  );
}
