"use server";

import { revalidatePath } from "next/cache";
import { CONFIRM_PHRASE, wipeInventory, type WipeTable } from "@/lib/listing/wipe";

export type WipeState = { error?: string; done?: { snapshot: string; total: number; counts: Record<WipeTable, number> } };

// Destructive. Behind the password gate like every route, and it still refuses unless the typed
// phrase and a snapshot name are present, so a stray click or a replayed request does nothing.
export async function wipeAction(_prev: WipeState, formData: FormData): Promise<WipeState> {
  const phrase = String(formData.get("phrase") ?? "").trim();
  const snapshot = String(formData.get("snapshot") ?? "").trim();
  const tookSnapshot = formData.get("tookSnapshot") === "on";

  if (!tookSnapshot) return { error: "Tick the box to confirm you took a database snapshot first." };
  if (snapshot.length < 3) return { error: "Type the name of the snapshot you took, so it is on record." };
  if (phrase !== CONFIRM_PHRASE) return { error: `Type ${CONFIRM_PHRASE} exactly to confirm.` };

  try {
    const counts = await wipeInventory();
    revalidatePath("/", "layout");
    return { done: { snapshot, total: Object.values(counts).reduce((a, b) => a + b, 0), counts } };
  } catch (e) {
    return { error: e instanceof Error ? `Nothing was deleted (the wipe is all-or-nothing): ${e.message}` : "Nothing was deleted." };
  }
}
