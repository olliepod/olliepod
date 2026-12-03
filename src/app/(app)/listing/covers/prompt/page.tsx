import Link from "next/link";
import { listPromptVersions } from "@/lib/covers/server";
import PromptEditor from "./PromptEditor";

export const dynamic = "force-dynamic";

// The catalog prompt (spec Phase 6 section 2): an editable setting with a version history.
export default async function PromptPage() {
  const versions = await listPromptVersions();
  const current = versions[0];
  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <div>
        <Link href="/listing/covers" className="text-xs text-[#a83c8f] underline">
          ← Cover photos
        </Link>
        <h1 className="page-title text-xl mt-1">Catalog prompt</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Sent with every cover, followed by a short note with the item&apos;s type and tagged size. Each save becomes a new
          version; covers remember which version made them.
        </p>
      </div>
      <PromptEditor
        current={{ id: current.id, version: current.version, text: current.text }}
        versions={versions.map((v) => ({ id: v.id, version: v.version, note: v.note, createdAt: v.createdAt.toISOString().slice(0, 10), covers: v._count.covers, text: v.text }))}
      />
    </div>
  );
}
