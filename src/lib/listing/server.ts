import "server-only";
import { prisma } from "@/lib/prisma";
import { comparePhotos, groupPhotos } from "./grouping";
import { ITEM_TYPES, SERIES } from "./catalog";

// ---------------------------------------------------------------------------
// Seeding and settings
// ---------------------------------------------------------------------------

let seeded = false;

/** Interactive transactions here loop over up to a few hundred photos; Prisma's 5 s default is too short over a remote connection. */
const TX = { maxWait: 15_000, timeout: 60_000 };

/** Self-healing seed, same pattern as ensureStandingBucketsSeeded: safe to call on every request. */
export async function ensureListingSeeded() {
  if (seeded) return;
  for (const s of SERIES) {
    await prisma.wnSeries.upsert({
      where: { code: s.code },
      update: { name: s.name, rangeStart: s.rangeStart, rangeEnd: s.rangeEnd, defaultNwt: s.defaultNwt },
      create: { code: s.code, name: s.name, rangeStart: s.rangeStart, rangeEnd: s.rangeEnd, defaultNwt: s.defaultNwt },
    });
  }
  for (const [i, t] of ITEM_TYPES.entries()) {
    const data = {
      label: t.label,
      suggestedPrice: t.suggestedPrice,
      measurementFields: [...t.measurementFields],
      measurementsOptional: t.measurementsOptional,
      noXCode: t.noXCode,
      sortOrder: i,
    };
    await prisma.wnItemType.upsert({ where: { key: t.key }, update: data, create: { key: t.key, ...data } });
  }
  await prisma.wnSetting.upsert({ where: { id: "singleton" }, update: {}, create: { id: "singleton" } });
  seeded = true;
}

export async function getSettings() {
  await ensureListingSeeded();
  return prisma.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } });
}

// ---------------------------------------------------------------------------
// Batches
// ---------------------------------------------------------------------------

export async function createBatch(name?: string) {
  await ensureListingSeeded();
  return prisma.wnBatch.create({ data: { name: name?.trim() || null } });
}

export async function listBatches() {
  const batches = await prisma.wnBatch.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  const ids = batches.map((b) => b.id);
  const [photoCounts, itemCounts] = await Promise.all([
    prisma.wnPhoto.groupBy({ by: ["batchId"], where: { batchId: { in: ids }, deletedAt: null }, _count: true }),
    prisma.wnItem.groupBy({ by: ["batchId", "status"], where: { batchId: { in: ids }, status: { not: "DELETED" } }, _count: true }),
  ]);
  return batches.map((b) => {
    const items = itemCounts.filter((c) => c.batchId === b.id);
    return {
      ...b,
      photoCount: photoCounts.find((c) => c.batchId === b.id)?._count ?? 0,
      itemCount: items.reduce((n, c) => n + c._count, 0),
      approvedCount: items.filter((c) => c.status !== "DRAFT").reduce((n, c) => n + c._count, 0),
    };
  });
}

export async function getBatch(batchId: string) {
  return prisma.wnBatch.findUnique({ where: { id: batchId } });
}

export async function getBatchWithItems(batchId: string) {
  const batch = await prisma.wnBatch.findUnique({ where: { id: batchId } });
  if (!batch) return null;
  const [items, unassigned] = await Promise.all([
    prisma.wnItem.findMany({
      where: { batchId, status: { not: "DELETED" } },
      orderBy: { stackPosition: "asc" },
      include: { photos: { where: { deletedAt: null }, orderBy: { position: "asc" } } },
    }),
    prisma.wnPhoto.findMany({ where: { batchId, itemId: null, deletedAt: null }, orderBy: { position: "asc" } }),
  ]);
  return { batch, items, unassigned };
}

// ---------------------------------------------------------------------------
// Photo registration (called after the browser has uploaded the object to B2)
// ---------------------------------------------------------------------------

export async function existingClientKeys(batchId: string, clientKeys: string[]): Promise<string[]> {
  const rows = await prisma.wnPhoto.findMany({
    where: { batchId, clientKey: { in: clientKeys }, deletedAt: null },
    select: { clientKey: true },
  });
  return rows.map((r) => r.clientKey);
}

export interface RegisterPhotoInput {
  batchId: string;
  clientKey: string;
  fileName?: string | null;
  b2Key: string;
  capturedAt?: Date | null;
  fileModifiedAt?: Date | null;
  width?: number | null;
  height?: number | null;
  isSeparator: boolean;
  /** Set when a photo is added straight to an item (add or retake on the review screen). */
  itemId?: string | null;
}

/**
 * Position means: order among the ungrouped photos while a photo has no item, and order inside
 * the item once it has one. A new ungrouped photo is inserted before the first ungrouped photo
 * that sorts after it (capture time, then modified time, then filename), else at the end, so
 * manual reorders are respected (only neighbours are compared). A photo added straight to an item
 * goes to the end of that item. An advisory lock keeps parallel uploads safe.
 */
export async function registerPhoto(input: RegisterPhotoInput) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.batchId}))`;
    const existing = await tx.wnPhoto.findUnique({ where: { batchId_clientKey: { batchId: input.batchId, clientKey: input.clientKey } } });
    if (existing && !existing.deletedAt) return existing;

    let position: number;
    let itemId: string | null = null;
    if (input.itemId) {
      const item = await tx.wnItem.findUnique({ where: { id: input.itemId } });
      if (!item || item.batchId !== input.batchId) throw new Error("That item is not in this batch.");
      itemId = item.id;
      const last = await tx.wnPhoto.aggregate({ where: { itemId, deletedAt: null }, _max: { position: true } });
      position = (last._max.position ?? -1) + 1;
    } else {
      const loose = await tx.wnPhoto.findMany({
        where: { batchId: input.batchId, itemId: null, deletedAt: null },
        orderBy: { position: "asc" },
        select: { id: true, position: true, capturedAt: true, fileModifiedAt: true, fileName: true },
      });
      const probe = { id: "new", capturedAt: input.capturedAt, fileModifiedAt: input.fileModifiedAt, fileName: input.fileName };
      const idx = loose.findIndex((p) => comparePhotos(probe, p) < 0);
      position = idx === -1 ? (loose.length ? loose[loose.length - 1].position + 1 : 0) : loose[idx].position;
      if (idx !== -1) {
        await tx.wnPhoto.updateMany({ where: { batchId: input.batchId, itemId: null, deletedAt: null, position: { gte: position } }, data: { position: { increment: 1 } } });
      }
    }
    const data = {
      fileName: input.fileName ?? null,
      b2Key: input.b2Key,
      kind: input.isSeparator ? ("SEPARATOR" as const) : ("DETAIL" as const),
      capturedAt: input.capturedAt ?? null,
      fileModifiedAt: input.fileModifiedAt ?? null,
      width: input.width ?? null,
      height: input.height ?? null,
      position,
      itemId,
      deletedAt: null,
    };
    if (existing) return tx.wnPhoto.update({ where: { id: existing.id }, data });
    return tx.wnPhoto.create({ data: { batchId: input.batchId, clientKey: input.clientKey, ...data } });
  }, TX);
}

/** Drag-to-reorder of the ungrouped photo strip: rewrites positions in the given order. */
export async function reorderUnassignedPhotos(batchId: string, orderedIds: string[]) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${batchId}))`;
    const rows = await tx.wnPhoto.findMany({ where: { batchId, id: { in: orderedIds }, itemId: null }, select: { id: true, position: true } });
    const slots = rows.map((r) => r.position).sort((a, b) => a - b);
    const ids = orderedIds.filter((id) => rows.some((r) => r.id === id));
    for (const [i, id] of ids.entries()) await tx.wnPhoto.update({ where: { id }, data: { position: slots[i] } });
  }, TX);
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

export class BatchLockedError extends Error {}

async function assertEditable(batchId: string) {
  const batch = await prisma.wnBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (batch.status !== "OPEN") throw new BatchLockedError("This batch is finalized. Un-finalize it before changing groups.");
}

async function nextStackPosition(batchId: string) {
  const last = await prisma.wnItem.aggregate({ where: { batchId, status: { not: "DELETED" } }, _max: { stackPosition: true } });
  return (last._max.stackPosition ?? 0) + 1;
}

/**
 * Builds items from photos that are not yet in an item. Each call starts fresh at the first
 * unassigned photo (a new upload chunk never continues the previous item; Ollie can merge).
 * Returns how many items were created.
 */
export async function groupNewPhotos(batchId: string): Promise<number> {
  await assertEditable(batchId);
  const settings = await getSettings();
  const photos = await prisma.wnPhoto.findMany({ where: { batchId, itemId: null, deletedAt: null }, orderBy: { position: "asc" } });
  const groups = groupPhotos(photos.map((p) => ({ id: p.id, isSeparator: p.kind === "SEPARATOR" })));
  let stack = await nextStackPosition(batchId);
  await prisma.$transaction(async (tx) => {
    for (const g of groups) {
      const item = await tx.wnItem.create({ data: { batchId, stackPosition: stack++, cost: settings.costPerItem } });
      for (const [i, p] of g.entries()) {
        await tx.wnPhoto.update({ where: { id: p.id }, data: { itemId: item.id, position: i, kind: i === 0 ? "COVER" : "DETAIL" } });
      }
    }
  }, TX);
  return groups.length;
}

/** Throws away all draft items and regroups every photo from scratch. Only allowed while nothing is approved. */
export async function regroupAll(batchId: string): Promise<number> {
  await assertEditable(batchId);
  const touched = await prisma.wnItem.count({ where: { batchId, status: { notIn: ["DRAFT", "DELETED"] } } });
  if (touched > 0) throw new BatchLockedError("Un-approve every item before regrouping from scratch.");
  await prisma.$transaction(async (tx) => {
    await tx.wnPhoto.updateMany({ where: { batchId, deletedAt: null, kind: { not: "SEPARATOR" } }, data: { itemId: null, kind: "DETAIL" } });
    await tx.wnItem.deleteMany({ where: { batchId } });
    // Re-number photo positions in capture order, preserving any manual order already set.
    const photos = await tx.wnPhoto.findMany({ where: { batchId, deletedAt: null }, orderBy: { position: "asc" } });
    for (const [i, p] of photos.entries()) await tx.wnPhoto.update({ where: { id: p.id }, data: { position: i } });
  }, TX);
  return groupNewPhotos(batchId);
}

async function renumberStack(tx: Pick<typeof prisma, "wnItem">, batchId: string, orderedIds: string[]) {
  for (const [i, id] of orderedIds.entries()) await tx.wnItem.update({ where: { id }, data: { stackPosition: i + 1 } });
  void batchId;
}

export async function movePhoto(photoId: string, toItemId: string, toIndex?: number) {
  const photo = await prisma.wnPhoto.findUniqueOrThrow({ where: { id: photoId } });
  await assertEditable(photo.batchId);
  const target = await prisma.wnItem.findUniqueOrThrow({ where: { id: toItemId } });
  if (target.batchId !== photo.batchId) throw new Error("That item is in a different batch.");
  await prisma.$transaction(async (tx) => {
    const others = await tx.wnPhoto.findMany({ where: { itemId: toItemId, deletedAt: null, id: { not: photoId } }, orderBy: { position: "asc" } });
    const at = Math.max(0, Math.min(toIndex ?? others.length, others.length));
    const order = [...others.slice(0, at).map((p) => p.id), photoId, ...others.slice(at).map((p) => p.id)];
    await tx.wnPhoto.update({ where: { id: photoId }, data: { itemId: toItemId } });
    for (const [i, id] of order.entries()) await tx.wnPhoto.update({ where: { id }, data: { position: i } });
    if (photo.itemId && photo.itemId !== toItemId) {
      const left = await tx.wnPhoto.findMany({ where: { itemId: photo.itemId, deletedAt: null }, orderBy: { position: "asc" } });
      for (const [i, p] of left.entries()) await tx.wnPhoto.update({ where: { id: p.id }, data: { position: i } });
    }
  }, TX);
}

export async function reorderItemPhotos(itemId: string, orderedIds: string[]) {
  const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemId } });
  await assertEditable(item.batchId);
  await prisma.$transaction(async (tx) => {
    for (const [i, id] of orderedIds.entries()) await tx.wnPhoto.updateMany({ where: { id, itemId }, data: { position: i } });
  }, TX);
}

/** Deletes a photo (soft delete). An item left with no photos is deleted too. */
export async function deletePhoto(photoId: string) {
  const photo = await prisma.wnPhoto.findUniqueOrThrow({ where: { id: photoId } });
  await assertEditable(photo.batchId);
  await prisma.wnPhoto.update({ where: { id: photoId }, data: { deletedAt: new Date() } });
  if (photo.itemId) {
    const left = await prisma.wnPhoto.count({ where: { itemId: photo.itemId, deletedAt: null } });
    if (left === 0) await deleteItem(photo.itemId);
  }
}

/** Splits an item: the given photo and every photo after it become a new item right after this one. */
export async function splitItem(itemId: string, atPhotoId: string) {
  const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemId } });
  await assertEditable(item.batchId);
  const photos = await prisma.wnPhoto.findMany({ where: { itemId, deletedAt: null }, orderBy: { position: "asc" } });
  const at = photos.findIndex((p) => p.id === atPhotoId);
  if (at <= 0) throw new Error("Pick a photo after the first one to split at.");
  const settings = await getSettings();
  await prisma.$transaction(async (tx) => {
    const created = await tx.wnItem.create({ data: { batchId: item.batchId, stackPosition: 0, cost: settings.costPerItem } });
    for (const [i, p] of photos.slice(at).entries()) {
      await tx.wnPhoto.update({ where: { id: p.id }, data: { itemId: created.id, position: i, kind: i === 0 ? "COVER" : p.kind === "COVER" ? "DETAIL" : p.kind } });
    }
    const all = await tx.wnItem.findMany({ where: { batchId: item.batchId, status: { not: "DELETED" }, id: { not: created.id } }, orderBy: { stackPosition: "asc" } });
    const order = all.flatMap((i) => (i.id === itemId ? [i.id, created.id] : [i.id]));
    await renumberStack(tx, item.batchId, order);
  }, TX);
}

/** Merges `fromId` into `intoId`: its photos are appended and the item disappears. */
export async function mergeItems(fromId: string, intoId: string) {
  if (fromId === intoId) return;
  const [from, into] = await Promise.all([prisma.wnItem.findUniqueOrThrow({ where: { id: fromId } }), prisma.wnItem.findUniqueOrThrow({ where: { id: intoId } })]);
  if (from.batchId !== into.batchId) throw new Error("Those items are in different batches.");
  await assertEditable(from.batchId);
  await prisma.$transaction(async (tx) => {
    const base = await tx.wnPhoto.count({ where: { itemId: intoId, deletedAt: null } });
    const moving = await tx.wnPhoto.findMany({ where: { itemId: fromId, deletedAt: null }, orderBy: { position: "asc" } });
    for (const [i, p] of moving.entries()) await tx.wnPhoto.update({ where: { id: p.id }, data: { itemId: intoId, position: base + i, kind: p.kind === "COVER" ? "DETAIL" : p.kind } });
    await tx.wnItem.update({ where: { id: fromId }, data: { status: "DELETED", stackPosition: 0 } });
    const rest = await tx.wnItem.findMany({ where: { batchId: from.batchId, status: { not: "DELETED" } }, orderBy: { stackPosition: "asc" } });
    await renumberStack(tx, from.batchId, rest.map((i) => i.id));
  }, TX);
}

export async function deleteItem(itemId: string) {
  const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemId } });
  await assertEditable(item.batchId);
  await prisma.$transaction(async (tx) => {
    await tx.wnItem.update({ where: { id: itemId }, data: { status: "DELETED", stackPosition: 0, numberValue: null, numberSuffix: "", displayNumber: null } });
    const rest = await tx.wnItem.findMany({ where: { batchId: item.batchId, status: { not: "DELETED" } }, orderBy: { stackPosition: "asc" } });
    await renumberStack(tx, item.batchId, rest.map((i) => i.id));
  }, TX);
}

export async function reorderItems(batchId: string, orderedIds: string[]) {
  await assertEditable(batchId);
  const live = await prisma.wnItem.findMany({ where: { batchId, status: { not: "DELETED" } }, select: { id: true } });
  const known = new Set(live.map((i) => i.id));
  const order = [...orderedIds.filter((id) => known.has(id)), ...live.map((i) => i.id).filter((id) => !orderedIds.includes(id))];
  await prisma.$transaction(async (tx) => renumberStack(tx, batchId, order), TX);
}
