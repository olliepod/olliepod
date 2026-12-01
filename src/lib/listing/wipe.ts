import "server-only";
import { prisma } from "@/lib/prisma";
import { ensureStandingBucketsSeeded } from "@/lib/buckets";

/**
 * Phase 1 wipe (spec section 1): clears the old OlliePod inventory-management data for a clean
 * slate. Children are deleted before parents. The list is explicit on purpose: only these tables
 * are ever touched, never the new Wn* listing tables and never anything else in the database
 * (the household budgeting app is a separate app).
 */
export const WIPE_ORDER = [
  "saleBundleComponent",
  "sale",
  "saleImport",
  "raidTrainPull",
  "raidTrain",
  "deathPileEntry",
  "deathPile",
  "resolvedNeedsWashUnit",
  "needsWashQueueItem",
  "orderLine",
  "haulSortEntry",
  "receipt",
  "haul",
  "bucketTransferLog",
  "startingCountEntry",
  "categoryBucket",
] as const;

export type WipeTable = (typeof WIPE_ORDER)[number];

/** The slice of the Prisma client the wipe uses, so tests can pass a fake. */
export type WipeDb = {
  [K in WipeTable]: { count: () => Promise<number>; deleteMany: () => Promise<{ count: number }> };
} & { $transaction: <T>(fn: (tx: WipeDb) => Promise<T>) => Promise<T> };

export const CONFIRM_PHRASE = "WIPE INVENTORY";

export async function countInventory(db: WipeDb = prisma as unknown as WipeDb): Promise<Record<WipeTable, number>> {
  const out = {} as Record<WipeTable, number>;
  for (const t of WIPE_ORDER) out[t] = await db[t].count();
  return out;
}

export async function wipeInventory(db: WipeDb = prisma as unknown as WipeDb): Promise<Record<WipeTable, number>> {
  const deleted = await db.$transaction(async (tx) => {
    const out = {} as Record<WipeTable, number>;
    for (const t of WIPE_ORDER) out[t] = (await tx[t].deleteMany()).count;
    return out;
  });
  // The standing buckets are recreated empty so the existing screens still render (zero counts).
  await ensureStandingBucketsSeeded();
  return deleted;
}
