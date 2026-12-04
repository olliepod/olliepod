import Link from "next/link";
import { listEvergreen } from "@/lib/listing/shows";
import EvergreenManager from "./EvergreenManager";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export default async function EvergreenPage() {
  const slots = await listEvergreen();
  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Dividers and 000A</h1>
        <p className="text-sm text-neutral-500 mt-1">
          The ten shop dividers (000, 100 … 900) and the 000A random pull are listings you make by hand in Whatnot. Link each one here once. They are never
          numbered, never get a barcode, and have no cost.
        </p>
      </div>
      <EvergreenManager
        slots={slots.map((s) => ({ slot: s.slot, label: s.label, kind: s.kind, linked: s.linked ? { id: s.linked.whatnotProductId, title: s.linked.title ?? "" } : null }))}
      />
    </div>
  );
}
