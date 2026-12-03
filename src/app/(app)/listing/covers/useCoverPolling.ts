"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { advanceCoversAction } from "./actions";

/**
 * While any of `openIds` is unfinished, asks the server every few seconds to move them along, and
 * refreshes the page when one finishes. Closing the page loses nothing: work resumes on the next visit.
 */
export function useCoverPolling(openIds: string[], everyMs = 4000) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const key = openIds.join(",");
  const busy = useRef(false);

  useEffect(() => {
    if (!key) return;
    const ids = key.split(",");
    let stopped = false;
    const tick = async () => {
      if (busy.current || stopped) return;
      busy.current = true;
      try {
        const r = await advanceCoversAction(ids);
        if ("error" in r) setError(r.error);
        else {
          setError(null);
          if (r.some((c) => c.status === "READY" || c.status === "FAILED")) router.refresh();
        }
      } finally {
        busy.current = false;
      }
    };
    void tick();
    const t = setInterval(tick, everyMs);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [key, everyMs, router]);

  return { error };
}
