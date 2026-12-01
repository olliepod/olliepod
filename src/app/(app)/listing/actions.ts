"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  BatchLockedError,
  createBatch,
  deleteItem,
  deletePhoto,
  groupNewPhotos,
  mergeItems,
  movePhoto,
  regroupAll,
  reorderItems,
  reorderUnassignedPhotos,
  splitItem,
} from "@/lib/listing/server";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

async function run(batchId: string, fn: () => Promise<string | void>): Promise<ActionResult> {
  try {
    const message = await fn();
    revalidatePath(`/listing/batches/${batchId}`);
    return { ok: true, message: message ?? undefined };
  } catch (e) {
    if (e instanceof BatchLockedError) return { ok: false, error: e.message };
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

export async function createBatchAction(formData: FormData) {
  const batch = await createBatch(String(formData.get("name") ?? ""));
  redirect(`/listing/batches/${batch.id}`);
}

export async function groupNewAction(batchId: string) {
  return run(batchId, async () => {
    const n = await groupNewPhotos(batchId);
    return n === 0 ? "No new photos to group." : `Made ${n} item${n === 1 ? "" : "s"}.`;
  });
}

export async function regroupAllAction(batchId: string) {
  return run(batchId, async () => `Regrouped into ${await regroupAll(batchId)} items.`);
}

export async function movePhotoAction(batchId: string, photoId: string, toItemId: string, toIndex?: number) {
  return run(batchId, () => movePhoto(photoId, toItemId, toIndex));
}

export async function splitItemAction(batchId: string, itemId: string, atPhotoId: string) {
  return run(batchId, () => splitItem(itemId, atPhotoId));
}

export async function mergeItemsAction(batchId: string, fromId: string, intoId: string) {
  return run(batchId, () => mergeItems(fromId, intoId));
}

export async function deletePhotoAction(batchId: string, photoId: string) {
  return run(batchId, () => deletePhoto(photoId));
}

export async function deleteItemAction(batchId: string, itemId: string) {
  return run(batchId, () => deleteItem(itemId));
}

export async function reorderItemsAction(batchId: string, orderedIds: string[]) {
  return run(batchId, () => reorderItems(batchId, orderedIds));
}

export async function reorderUnassignedAction(batchId: string, orderedIds: string[]) {
  return run(batchId, () => reorderUnassignedPhotos(batchId, orderedIds));
}
