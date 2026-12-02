import Link from "next/link";
import { notFound } from "next/navigation";
import { LabelError, batchLabelPages } from "@/lib/labels/server";
import { prisma } from "@/lib/prisma";
import LabelSvg from "../../../LabelSvg";

export const dynamic = "force-dynamic";

// A batch's labels in stack order (spec Phase 2): preview, then print all as one PDF.
export default async function BatchLabelsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const batch = await prisma.wnBatch.findUnique({ where: { id } });
  if (!batch) notFound();
  let result: Awaited<ReturnType<typeof batchLabelPages>> | null = null;
  let problem: string | null = null;
  try {
    result = await batchLabelPages(id);
  } catch (e) {
    if (e instanceof LabelError) problem = e.message;
    else throw e;
  }
  const name = batch.name ?? batch.createdAt.toLocaleDateString();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/listing/batches/${id}/finalize`} className="text-xs text-[#a83c8f] underline">
          ← Numbers list
        </Link>
        <h1 className="page-title text-xl mt-1">Labels: {name}</h1>
      </div>

      {problem || !result ? (
        <p className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">{problem}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <a href={`/api/listing/batches/${id}/labels`} target="_blank" rel="noreferrer" className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white">
              Print all {result.pages.length} labels
            </a>
            <span className="text-xs text-neutral-500">
              {result.numbered} numbered{result.pages.length > result.numbered ? `, ${result.pages.length - result.numbered} HOLD or SOLD to keep the stack in order` : ""}.
            </span>
            <Link href="/listing/labels" className="text-xs text-[#a83c8f] underline">
              Print settings, reprint one, scan test
            </Link>
          </div>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-3">
            {result.pages.map((p, i) => (
              <li key={i} className="flex flex-col items-center gap-1">
                <LabelSvg page={p} width={176} />
                <span className="text-[11px] text-neutral-500">#{i + 1} in the stack</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
