"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveAgingDaysAction } from "../whatnotActions";

export default function AgingDays({ days }: { days: number }) {
  const router = useRouter();
  const [value, setValue] = useState(String(days));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex items-end gap-2 text-xs text-neutral-600"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await saveAgingDaysAction(Number(value));
        setBusy(false);
        if (!r.ok) setError(r.error);
        else router.refresh();
      }}
    >
      <label className="flex flex-col gap-1">
        Count as old after (days)
        <input value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="w-24 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
      </label>
      <button type="submit" disabled={busy} className="rounded-full border border-neutral-400 px-4 py-1.5 text-sm disabled:opacity-50">
        Save
      </button>
      {error && (
        <span role="alert" className="text-sm text-red-700">
          {error}
        </span>
      )}
    </form>
  );
}
