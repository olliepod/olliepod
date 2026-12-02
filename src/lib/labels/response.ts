import { NextResponse } from "next/server";
import { LabelError } from "./server";

/** A PDF shown in the browser (inline), never cached: labels change when a batch is un-finalized. */
export function pdfResponse(bytes: Uint8Array, fileName: string): Response {
  const safe = fileName.replace(/[^A-Za-z0-9._-]+/g, "-");
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safe}"`,
      "Cache-Control": "no-store",
    },
  });
}

export function labelErrorResponse(e: unknown): Response {
  if (e instanceof LabelError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
}
