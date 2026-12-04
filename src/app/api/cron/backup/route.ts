import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { runBackup } from "@/lib/backup/server";

// Called by Vercel Cron every night (see vercel.json). Vercel sends `Authorization: Bearer <CRON_SECRET>` when the
// CRON_SECRET environment variable is set. Without it this route refuses to run, so it can never be triggered openly.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = request.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  return given.length === want.length && timingSafeEqual(Buffer.from(given), Buffer.from(want));
}

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not set in Vercel." }, { status: 503 });
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await runBackup();
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
