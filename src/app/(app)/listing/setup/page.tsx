import Link from "next/link";
import { storageProblems } from "@/lib/storage";
import SetupChecks from "./SetupChecks";
import WhatnotChecks from "./WhatnotChecks";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Row = { name: string; need: string; optional?: string };

// Names only: this page never shows a value.
const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Photo storage (Backblaze B2)",
    rows: [
      { name: "B2_ENDPOINT", need: "Uploading photos" },
      { name: "B2_KEY_ID", need: "Uploading photos" },
      { name: "B2_APPLICATION_KEY", need: "Uploading photos" },
      { name: "B2_BUCKET_NAME", need: "Uploading photos" },
      { name: "B2_PUBLIC_URL", need: "", optional: "Optional. Without it, photos are shown through private links that expire after an hour, which is fine." },
    ],
  },
  {
    title: "AI",
    rows: [
      { name: "ANTHROPIC_API_KEY", need: "Reading tags and the Measurements screen" },
      { name: "FAL_KEY", need: "Cover photos (bake-off and covers)" },
    ],
  },
  {
    title: "Whatnot",
    rows: [
      { name: "WHATNOT_API_TOKEN", need: "Sending listings to Whatnot" },
      { name: "CRON_SECRET", need: "The nightly backup (any long random text)" },
    ],
  },
  {
    title: "App",
    rows: [
      { name: "DATABASE_URL", need: "Everything" },
      { name: "APP_PASSWORD", need: "Signing in" },
      { name: "SESSION_SECRET", need: "Signing in" },
    ],
  },
];

export default function SetupPage() {
  const isSet = (name: string) => Boolean(process.env[name]?.trim());
  const endpointProblem = storageProblems().find((p) => p.startsWith("B2_ENDPOINT should"));
  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Setup check</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Which settings the app can see in Vercel. Values are never shown here. After adding or changing a setting in
          Vercel, redeploy, then come back and run the checks.
        </p>
      </div>

      {GROUPS.map((g) => (
        <section key={g.title} className="rounded-lg border border-neutral-200 p-4">
          <h2 className="text-sm font-semibold text-neutral-900 mb-2">{g.title}</h2>
          <ul className="flex flex-col gap-1.5">
            {g.rows.map((r) => {
              const ok = isSet(r.name);
              return (
                <li key={r.name} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className={ok ? "text-green-700" : r.optional ? "text-neutral-400" : "text-red-700"} aria-hidden="true">
                    {ok ? "✓" : r.optional ? "–" : "✗"}
                  </span>
                  <code className="text-xs font-mono text-neutral-900">{r.name}</code>
                  <span className={`text-xs ${ok ? "text-neutral-500" : r.optional ? "text-neutral-500" : "text-red-700"}`}>
                    {ok ? "set" : r.optional ? "not set" : "missing"}
                    {r.need && ` · needed for: ${r.need}`}
                  </span>
                  {r.name === "B2_ENDPOINT" && ok && endpointProblem && <span className="basis-full text-xs text-red-700 pl-5">{endpointProblem}.</span>}
                  {r.optional && !ok && <span className="basis-full text-xs text-neutral-500 pl-5">{r.optional}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <SetupChecks />
      <WhatnotChecks />
    </div>
  );
}
