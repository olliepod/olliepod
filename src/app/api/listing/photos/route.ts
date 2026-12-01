import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getBatch, registerPhoto } from "@/lib/listing/server";
import { listingPhotoKey } from "@/lib/storage";

// Called by the browser after a photo has been uploaded to B2. Protected by proxy.ts like every route.
const Body = z.object({
  batchId: z.string().min(1),
  clientKey: z.string().min(1).max(500),
  fileName: z.string().max(300).nullish(),
  capturedAt: z.string().datetime({ offset: true }).nullish(),
  fileModifiedAt: z.string().datetime({ offset: true }).nullish(),
  width: z.number().int().positive().nullish(),
  height: z.number().int().positive().nullish(),
  isSeparator: z.boolean(),
  itemId: z.string().min(1).nullish(),
});

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const b = parsed.data;
  const batch = await getBatch(b.batchId);
  if (!batch) return NextResponse.json({ error: "Batch not found." }, { status: 404 });
  if (batch.status !== "OPEN") return NextResponse.json({ error: "This batch is finalized." }, { status: 409 });

  const photo = await registerPhoto({
    batchId: b.batchId,
    clientKey: b.clientKey,
    fileName: b.fileName,
    // The key is derived on the server, never taken from the browser.
    b2Key: listingPhotoKey(b.batchId, b.clientKey),
    capturedAt: b.capturedAt ? new Date(b.capturedAt) : null,
    fileModifiedAt: b.fileModifiedAt ? new Date(b.fileModifiedAt) : null,
    width: b.width,
    height: b.height,
    isSeparator: b.isSeparator,
    itemId: b.itemId,
  });
  return NextResponse.json({ id: photo.id });
}
