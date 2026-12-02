import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getBatch } from "@/lib/listing/server";
import { MAX_PHOTO_BYTES, StorageNotConfiguredError, putListingPhoto } from "@/lib/storage";

// The phone sends each (already shrunk) photo here and the app saves it to Backblaze. Going through
// the app means the bucket needs no CORS rule. Protected by proxy.ts like every route.
export const maxDuration = 60;

const Query = z.object({ batchId: z.string().min(1).max(100), clientKey: z.string().min(1).max(500) });

const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export async function POST(request: NextRequest) {
  const q = Query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!q.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_PHOTO_BYTES) return NextResponse.json({ error: "This photo is too large." }, { status: 413 });

  const batch = await getBatch(q.data.batchId);
  if (!batch) return NextResponse.json({ error: "Batch not found." }, { status: 404 });
  if (batch.status !== "OPEN") return NextResponse.json({ error: "This batch is finalized." }, { status: 409 });

  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length === 0) return NextResponse.json({ error: "The photo was empty." }, { status: 400 });
  if (body.length > MAX_PHOTO_BYTES) return NextResponse.json({ error: "This photo is too large." }, { status: 413 });
  if (!isJpeg(body)) return NextResponse.json({ error: "The photo was not a JPEG." }, { status: 400 });

  try {
    const key = await putListingPhoto(q.data.batchId, q.data.clientKey, body);
    return NextResponse.json({ key });
  } catch (e) {
    if (e instanceof StorageNotConfiguredError) {
      // Not worth retrying: every photo would fail the same way until the settings are added.
      return NextResponse.json({ error: e.message, code: "storage_not_configured" }, { status: 503 });
    }
    // Backblaze hiccups are worth a retry from the phone.
    return NextResponse.json({ error: "Photo storage did not accept the photo. Trying again." }, { status: 502 });
  }
}
