import Link from "next/link";
import { getSettings } from "@/lib/listing/server";
import BackupNow from "./BackupNow";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function BackupPage() {
  const s = await getSettings();
  const cronReady = Boolean(process.env.CRON_SECRET);
  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Backups</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Every night the whole database is saved to your photo storage in a folder called <code>backups</code>, and copies older than 14 days are removed.
        </p>
      </div>
      <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-2 text-sm">
        <div>
          <span className="text-neutral-500">Last backup: </span>
          {s.lastBackupAt ? s.lastBackupAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "none yet"}
        </div>
        {s.lastBackupNote && <div className={s.lastBackupNote.startsWith("FAILED") ? "text-red-700" : "text-neutral-700"}>{s.lastBackupNote}</div>}
        <div className={cronReady ? "text-green-700" : "text-amber-800"}>
          {cronReady ? "The nightly job is switched on." : "The nightly job is NOT on yet: add CRON_SECRET in Vercel (any long random text), then redeploy."}
        </div>
      </section>
      <BackupNow />
    </div>
  );
}
