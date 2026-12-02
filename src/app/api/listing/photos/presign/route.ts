import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getBatch } from "@/lib/listing/server";
import { StorageNotConfiguredError, createListingUploadUrl } from "@/lib/storage";

const Body = z.object({ batchId: z.string().min(1), clientKey: z.string().min(1).max(500) });

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const batch = await getBatch(parsed.data.batchId);
  if (!batch) return NextResponse.json({ error: "Batch not found." }, { status: 404 });
  if (batch.status !== "OPEN") return NextResponse.json({ error: "This batch is finalized." }, { status: 409 });
  try {
    return NextResponse.json(await createListingUploadUrl(parsed.data.batchId, parsed.data.clientKey));
  } catch (e) {
    if (e instanceof StorageNotConfiguredError) {
      // Not worth retrying: every photo would fail the same way until the settings are added.
      return NextResponse.json({ error: e.message, code: "storage_not_configured" }, { status: 503 });
    }
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to create upload URL." }, { status: 500 });
  }
}
