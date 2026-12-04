"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { runBackup } from "@/lib/backup/server";
import {
  PushUserError,
  defaultPushDeps,
  deleteOriginals,
  queueForPush,
  retryItem,
  runPushStep,
  runSyncStep,
  verifyWhatnotCopy,
  type PushProgress,
  type QueueResult,
} from "@/lib/listing/push";
import {
  addEvergreenToShow,
  addItemsToShow,
  bulkPriceChange,
  bulkPriceMatches,
  findEvergreenCandidates,
  linkEvergreen,
  readdToShow,
  refreshShows,
  reupRandomPull,
  setPrice,
  unlinkEvergreen,
  type AddResult,
  type BulkPriceChange,
  type BulkPriceFilter,
  type ReaddResult,
} from "@/lib/listing/shows";
import { describePushError } from "@/lib/listing/push";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function run<T extends object>(paths: string[], fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const r = await fn();
    for (const p of paths) revalidatePath(p);
    return { ok: true, ...r };
  } catch (e) {
    const known = e instanceof PushUserError || (e instanceof Error && /WHATNOT_API_TOKEN/.test(e.message));
    return { ok: false, error: known ? (e as Error).message : describePushError(e) };
  }
}

// ---- Push ---------------------------------------------------------------

export async function queuePushAction(batchId: string, includePushed: boolean): Promise<Result<QueueResult>> {
  return run([`/listing/batches/${batchId}/push`], () => queueForPush({ batchId }, { includePushed }));
}

export async function runPushStepAction(batchId: string): Promise<Result<{ progress: PushProgress }>> {
  return run([`/listing/batches/${batchId}/push`], async () => ({ progress: await runPushStep(defaultPushDeps(), { batchId }, 4) }));
}

export async function retryItemAction(batchId: string, itemId: string): Promise<Result> {
  return run([`/listing/batches/${batchId}/push`], async () => { await retryItem(itemId); return {}; });
}

export async function runSyncStepAction(skip: string[]): Promise<Result<{ done: number; remaining: number; failed: { itemId: string; error?: string }[] }>> {
  return run(["/listing/prices"], () => runSyncStep(defaultPushDeps(), { skip: skip.slice(0, 500) }));
}

export async function verifyCopiesAction(batchId: string, itemIds: string[]): Promise<Result<{ checks: { itemId: string; ok: boolean; reason?: string }[] }>> {
  return run([`/listing/batches/${batchId}/push`], async () => {
    const deps = defaultPushDeps();
    const checks = [];
    for (const id of itemIds.slice(0, 10)) checks.push(await verifyWhatnotCopy(id, deps));
    return { checks };
  });
}

export async function deleteOriginalsAction(batchId: string, itemId: string): Promise<Result<{ deleted: number }>> {
  return run([`/listing/batches/${batchId}/push`], async () => {
    const r = await deleteOriginals(itemId, defaultPushDeps());
    if (!r.ok) throw new PushUserError(r.reason);
    return { deleted: r.deleted };
  });
}

// ---- Shows --------------------------------------------------------------

export async function refreshShowsAction(): Promise<Result> {
  return run(["/listing/shows"], async () => { await refreshShows(defaultPushDeps().api); return {}; });
}

export async function addToShowAction(showId: string, itemIds: string[]): Promise<Result<{ results: AddResult[] }>> {
  return run([`/listing/shows/${showId}`], async () => ({ results: await addItemsToShow(showId, itemIds.slice(0, 25), defaultPushDeps()) }));
}

export async function addEvergreenToShowAction(showId: string): Promise<Result<{ results: { slot: string; outcome: string; message?: string }[] }>> {
  return run([`/listing/shows/${showId}`], async () => ({ results: await addEvergreenToShow(showId, defaultPushDeps()) }));
}

export async function readdAction(toShowId: string, itemIds: string[], restockZero: string[]): Promise<Result<{ results: ReaddResult[] }>> {
  return run([`/listing/shows/${toShowId}`], async () => ({ results: await readdToShow(toShowId, itemIds.slice(0, 20), defaultPushDeps(), restockZero) }));
}

// ---- Prices -------------------------------------------------------------

export async function setPriceAction(showId: string | null, itemIds: string[], price: number): Promise<Result<{ changed: number; toSend: number }>> {
  return run([showId ? `/listing/shows/${showId}` : "/listing/prices", "/listing/prices"], () => setPrice(itemIds.slice(0, 600), price));
}

export async function previewBulkPriceAction(filter: BulkPriceFilter): Promise<Result<{ items: { id: string; number: string | null; price: number | null }[] }>> {
  return run([], async () => ({ items: (await bulkPriceMatches(filter)).map((m) => ({ id: m.id, number: m.displayNumber, price: m.price })) }));
}

export async function bulkPriceAction(filter: BulkPriceFilter, change: BulkPriceChange): Promise<Result<{ changed: number; toSend: number }>> {
  return run(["/listing/prices"], () => bulkPriceChange(filter, change));
}

// ---- Evergreen ----------------------------------------------------------

export async function findEvergreenAction(search: string): Promise<Result<{ found: { id: string; title: string; slot: string | null }[] }>> {
  return run([], async () => ({ found: await findEvergreenCandidates(defaultPushDeps().api, search) }));
}

export async function linkEvergreenAction(slot: string, productId: string): Promise<Result> {
  return run(["/listing/evergreen"], async () => { await linkEvergreen(defaultPushDeps().api, slot, productId); return {}; });
}

export async function unlinkEvergreenAction(slot: string): Promise<Result> {
  return run(["/listing/evergreen"], async () => { await unlinkEvergreen(slot); return {}; });
}

export async function reupAction(): Promise<Result<{ quantity: number }>> {
  return run(["/listing/evergreen"], async () => ({ quantity: await reupRandomPull(defaultPushDeps().api) }));
}

// ---- Safety -------------------------------------------------------------

export async function saveAgingDaysAction(days: number): Promise<Result> {
  return run(["/listing/aging"], async () => {
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new PushUserError("Enter a whole number of days from 1 to 365.");
    await prisma.wnSetting.update({ where: { id: "singleton" }, data: { agingDays: days } });
    return {};
  });
}

export async function backupNowAction(): Promise<Result<{ note: string }>> {
  return run(["/listing/backup"], async () => {
    const r = await runBackup();
    if (!r.ok) throw new PushUserError(r.note);
    return { note: r.note };
  });
}
