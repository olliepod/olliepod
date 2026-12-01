import { NextResponse } from "next/server";
import { readItem } from "@/lib/listing/ai";

// One AI reading for one item. The review screen calls this for every item with a small
// concurrency limit, so a closed tab or a failed item never loses the others' progress.
export const maxDuration = 120;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const r = await readItem(id);
    return NextResponse.json({ ok: true, skipped: r.skipped });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "The AI reading failed." }, { status: 500 });
  }
}
