"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { CoverConfigError } from "@/lib/covers/provider";
import {
  CoverError,
  advanceCovers,
  approveCover,
  chooseWinner,
  createBakeoff,
  generateCover,
  generateUpgradedCover,
  keepOriginalCover,
  rateCover,
  restorePromptVersion,
  savePromptVersion,
  undoCoverChoice,
} from "@/lib/covers/server";

export type Result = { ok: true; message?: string; id?: string } | { ok: false; error: string };

async function run(paths: string[], fn: () => Promise<string | { message?: string; id?: string } | void>): Promise<Result> {
  try {
    const r = await fn();
    for (const p of paths) revalidatePath(p);
    return typeof r === "string" ? { ok: true, message: r } : { ok: true, ...(r ?? {}) };
  } catch (e) {
    if (e instanceof CoverError || e instanceof CoverConfigError) return { ok: false, error: e.message };
    return { ok: false, error: e instanceof Error ? `Something went wrong: ${e.message}` : "Something went wrong." };
  }
}

export async function savePromptAction(text: string, note: string): Promise<Result> {
  return run(["/listing/covers/prompt"], async () => `Saved as version ${(await savePromptVersion(text, note)).version}.`);
}

export async function restorePromptAction(id: string): Promise<Result> {
  return run(["/listing/covers/prompt"], async () => `Restored as version ${(await restorePromptVersion(id)).version}.`);
}

export async function startBakeoffAction(itemIds: string[], candidateKeys: string[]): Promise<Result> {
  return run(["/listing/covers/bakeoff"], async () => ({ id: (await createBakeoff(itemIds, candidateKeys)).id }));
}

/** Called by open pages every few seconds: moves unfinished covers along and reports their status. */
export async function advanceCoversAction(ids: string[]): Promise<{ id: string; status: string }[] | { error: string }> {
  try {
    return await advanceCovers(ids.slice(0, 200));
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not check the covers." };
  }
}

export async function rateCoverAction(coverId: string, rating: number | null): Promise<Result> {
  return run([], () => rateCover(coverId, rating));
}

export async function chooseWinnerAction(bakeoffId: string, candidateKey: string): Promise<Result> {
  return run(["/listing/covers", "/listing/covers/bakeoff"], () => chooseWinner(bakeoffId, candidateKey));
}

export async function generateCoverAction(batchId: string, itemId: string): Promise<Result> {
  return run([`/listing/batches/${batchId}/covers`], async () => ({ id: (await generateCover(itemId)).id }));
}

/** "Regenerate at medium": one new cover with the better setting of the chosen model. */
export async function generateUpgradeAction(batchId: string, itemId: string): Promise<Result> {
  return run([`/listing/batches/${batchId}/covers`], async () => ({ id: (await generateUpgradedCover(itemId)).id }));
}

/** Queues a cover for every item in the batch that has no cover choice and no cover in progress or ready. */
export async function generateMissingAction(batchId: string): Promise<Result> {
  return run([`/listing/batches/${batchId}/covers`], async () => {
    const items = await prisma.wnItem.findMany({
      where: { batchId, coverChoice: "NONE", status: { in: ["FINALIZED", "PUSHED", "LISTED", "UNSOLD", "RETURNED"] }, covers: { none: { status: { in: ["QUEUED", "RUNNING", "READY"] }, bakeoffId: null } } },
      select: { id: true },
    });
    for (const i of items) await generateCover(i.id);
    return `Started ${items.length} cover${items.length === 1 ? "" : "s"}.`;
  });
}

export async function approveCoverAction(batchId: string, coverId: string): Promise<Result> {
  return run([`/listing/batches/${batchId}/covers`, "/listing/covers"], () => approveCover(coverId));
}

export async function keepOriginalAction(batchId: string, itemId: string): Promise<Result> {
  return run([`/listing/batches/${batchId}/covers`, "/listing/covers"], () => keepOriginalCover(itemId));
}

export async function undoChoiceAction(batchId: string, itemId: string): Promise<Result> {
  return run([`/listing/batches/${batchId}/covers`, "/listing/covers"], () => undoCoverChoice(itemId));
}
