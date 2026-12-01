"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { ItemLockedError, approveAllComplete, approveItem, saveItem, unapproveItem } from "@/lib/listing/review";

export type SaveResult = { ok: true } | { ok: false; error: string };
export type ApproveResult = { ok: true } | { ok: false; problems: string[] };

function fail(e: unknown): { ok: false; error: string } {
  if (e instanceof ItemLockedError) return { ok: false, error: e.message };
  if (e instanceof ZodError) return { ok: false, error: "That value is not allowed." };
  return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
}

export async function saveItemAction(itemId: string, patch: unknown): Promise<SaveResult> {
  try {
    await saveItem(itemId, patch);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function approveItemAction(batchId: string, itemId: string): Promise<ApproveResult> {
  const r = await approveItem(itemId);
  revalidatePath(`/listing/batches/${batchId}/review`);
  return r;
}

export async function unapproveItemAction(batchId: string, itemId: string): Promise<SaveResult> {
  try {
    await unapproveItem(itemId);
    revalidatePath(`/listing/batches/${batchId}/review`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function approveAllCompleteAction(batchId: string) {
  const r = await approveAllComplete(batchId);
  revalidatePath(`/listing/batches/${batchId}/review`);
  return r;
}
