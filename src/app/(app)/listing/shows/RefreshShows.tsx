"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { refreshShowsAction } from "../whatnotActions";

export default function RefreshShows({ hasShows }: { hasShows: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await refreshShowsAction();
            if (!r.ok) setError(r.error);
            setBusy(false);
            router.refresh();
          }}
          className="rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "Asking Whatnot…" : hasShows ? "Refresh shows from Whatnot" : "Get shows from Whatnot"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
