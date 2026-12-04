"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { backupNowAction } from "../whatnotActions";

export default function BackupNow() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setMessage(null);
            setError(null);
            const r = await backupNowAction();
            setBusy(false);
            if (r.ok) setMessage(r.note);
            else setError(r.error);
            router.refresh();
          }}
          className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "Backing up…" : "Back up now"}
        </button>
      </div>
      {message && <p className="text-sm text-neutral-800">{message}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
