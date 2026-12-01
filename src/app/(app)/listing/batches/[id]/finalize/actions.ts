"use server";

import { revalidatePath } from "next/cache";
import { FinalizeError, finalizeBatch, unfinalizeBatch } from "@/lib/listing/finalize";
import { NumberingExhaustedError } from "@/lib/listing/numbering";

export type FinalizeResult = { ok: true; message: string } | { ok: false; error: string };

function revalidate(batchId: string) {
  for (const p of ["", "/review", "/finalize"]) revalidatePath(`/listing/batches/${batchId}${p}`);
  revalidatePath("/listing");
}

function fail(e: unknown): FinalizeResult {
  if (e instanceof FinalizeError || e instanceof NumberingExhaustedError) return { ok: false, error: e.message };
  return { ok: false, error: e instanceof Error ? `Nothing was changed: ${e.message}` : "Nothing was changed." };
}

export async function finalizeAction(batchId: string): Promise<FinalizeResult> {
  try {
    const r = await finalizeBatch(batchId);
    revalidate(batchId);
    return { ok: true, message: `Numbered ${r.numbered} item${r.numbered === 1 ? "" : "s"}${r.held ? `, ${r.held} on HOLD` : ""}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function unfinalizeAction(batchId: string): Promise<FinalizeResult> {
  try {
    const r = await unfinalizeBatch(batchId);
    revalidate(batchId);
    return { ok: true, message: `Released ${r.released} number${r.released === 1 ? "" : "s"}. Their labels are void; finalize again for new ones.` };
  } catch (e) {
    return fail(e);
  }
}
