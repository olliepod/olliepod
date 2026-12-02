import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { existingClientKeys } from "@/lib/listing/server";
import { storageProblems } from "@/lib/storage";

// Resume support: the browser sends the keys of the files it is about to upload and gets back
// the ones already stored, so a re-selected chunk skips what is done. It also reports whether
// photo storage is set up, so the phone stops before processing anything if it is not.
const Body = z.object({ batchId: z.string().min(1), clientKeys: z.array(z.string().min(1).max(500)).max(1000) });

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const problems = storageProblems();
  const done = await existingClientKeys(parsed.data.batchId, parsed.data.clientKeys);
  return NextResponse.json({ done, storage: { ready: problems.length === 0, problems } });
}
