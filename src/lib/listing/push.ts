import "server-only";
import { prisma } from "@/lib/prisma";
import { canDeleteOriginals } from "@/lib/covers/retention";
import { deleteListingObjects, listingPhotoUrl } from "@/lib/storage";
import { WhatnotApiError, whatnotFromEnv } from "@/lib/whatnot/client";
import { WhatnotApi, type WnProduct } from "@/lib/whatnot/api";
import {
  MappingError,
  buildCreateBody,
  buildUpdateBody,
  buildVariantPatch,
  isWhatnotHostedImage,
  pushProblems,
  type PushableItem,
} from "@/lib/whatnot/listingMap";
import { getSettings } from "./server";

// Push to Whatnot (spec Phase 3 section 1). Each item runs a short sequence of calls and saves its progress after
// every step, so a failure resumes where it stopped and a second run updates instead of creating a duplicate.
//
//   created  -> product exists on Whatnot (id saved right away)
//   variant  -> sku, external_id and price set
//   stocked  -> quantity 1
//   published-> auction format set (this publishes the draft)

export const PUSH_STEPS = ["created", "variant", "stocked", "published"] as const;
type PushStep = (typeof PUSH_STEPS)[number];
const rank = (s: string | null | undefined) => (s ? PUSH_STEPS.indexOf(s as PushStep) + 1 : 0);

/** At most this many photos go to Whatnot per listing (the cover first). Whatnot documents no limit; 10 is a safe working cap. */
export const MAX_MEDIA = 10;

/** Whatnot loads photos in the background. After this long without a single photo arriving, the push gives up with a message. */
export const MEDIA_WAIT_MS = 10 * 60 * 1000;
/** How long an item waits for its photos before it is tried again. */
const MEDIA_RETRY_MS = 20 * 1000;

/** A claim older than this is a push that died (closed tab, timeout) and is put back in the queue. */
const STALE_PUSH_MS = 3 * 60 * 1000;

/** Statuses an item can be pushed from. Draft, approved, sold and deleted items never are. */
const PUSHABLE = ["FINALIZED", "PUSHED", "LISTED", "UNSOLD", "RETURNED"] as const;

export interface PushDeps {
  api: WhatnotApi;
  /** A URL Whatnot can fetch the photo from. It must stay valid while Whatnot ingests (asynchronous). */
  photoUrl: (key: string) => Promise<string>;
  /** Reads an image URL, for the "does Whatnot really hold it" check. Injected for tests. */
  fetchImpl?: typeof fetch;
  /** Pauses between photo checks. Injected for tests. */
  wait?: (ms: number) => Promise<void>;
}

export function defaultPushDeps(): PushDeps {
  return {
    api: new WhatnotApi(whatnotFromEnv()),
    // A day is long enough for Whatnot to ingest, even if its queue is slow.
    photoUrl: (key) => listingPhotoUrl(key, 24 * 3600),
  };
}

export class PushUserError extends Error {}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type ItemFull = Awaited<ReturnType<typeof loadItem>>;

async function loadItem(id: string) {
  return prisma.wnItem.findUniqueOrThrow({
    where: { id },
    include: { photos: { where: { deletedAt: null, hidden: false, kind: { not: "SEPARATOR" } }, orderBy: { position: "asc" } }, covers: true },
  });
}

function toPushable(i: ItemFull): PushableItem {
  return {
    barcodeId: i.barcodeId,
    displayNumber: i.displayNumber,
    title: i.title,
    description: i.description,
    seriesCode: i.seriesCode,
    accessoryKind: i.accessoryKind,
    subCategory: i.subCategory,
    typeKey: i.typeKey,
    brand: i.brand,
    color: i.color,
    sizeRaw: i.sizeRaw,
    sizeDisplay: i.sizeDisplay,
    condition: i.condition,
    price: i.price,
  };
}

/** The keys of the photos sent to Whatnot, cover first. The approved AI cover leads; the original photos follow it. */
export function mediaKeys(i: Pick<ItemFull, "coverChoice" | "approvedCoverId" | "photos" | "covers">): { key: string; alt: string }[] {
  const photos = i.photos;
  const originalCover = photos.find((p) => p.kind === "COVER") ?? photos[0];
  const out: { key: string; alt: string }[] = [];
  if (i.coverChoice === "GENERATED") {
    const cover = i.covers.find((c) => c.id === i.approvedCoverId);
    if (!cover?.b2Key) throw new PushUserError("The approved AI cover is missing. Approve a cover again.");
    out.push({ key: cover.b2Key, alt: "Catalog cover" });
    for (const p of photos) out.push({ key: p.b2Key, alt: "Photo" });
  } else if (i.coverChoice === "ORIGINAL") {
    if (!originalCover) throw new PushUserError("The item has no photos.");
    out.push({ key: originalCover.b2Key, alt: "Cover" });
    for (const p of photos) if (p.id !== originalCover.id) out.push({ key: p.b2Key, alt: "Photo" });
  } else {
    throw new PushUserError("Its cover photo is not chosen (approve an AI cover or keep the original).");
  }
  return out.slice(0, MAX_MEDIA);
}

/** Ollie's "Reduced" shipping profile: looked up by name once, cached, and a loud failure if it is gone. */
export async function reducedProfileId(api: WhatnotApi): Promise<string> {
  const settings = await getSettings();
  if (settings.reducedProfileId) return settings.reducedProfileId;
  const found = await api.findDimensionProfile("Reduced");
  if (!found) throw new PushUserError('Your shipping profile named "Reduced" was not found in Whatnot. Create it (or fix its name) and try again.');
  await prisma.wnSetting.update({ where: { id: "singleton" }, data: { reducedProfileId: found.id } });
  return found.id;
}

/** Plain-language text for what went wrong. Never includes the token. */
export function describePushError(e: unknown): string {
  if (e instanceof PushUserError || e instanceof MappingError) return e.message;
  if (e instanceof WhatnotApiError) {
    if (e.problemType === "field-not-editable" || e.problemType === "variant_not_editable" || e.problemType === "variant-not-editable") {
      return "Whatnot will not allow this edit right now (the item is probably in a live show). It will be retried after the show.";
    }
    if (e.response.status === 401 || e.response.status === 403) return "Whatnot refused the app's token. Check WHATNOT_API_TOKEN in Vercel.";
    return e.message.slice(0, 500);
  }
  return e instanceof Error ? e.message.slice(0, 500) : "Something went wrong.";
}

// ---------------------------------------------------------------------------
// Finding a product Whatnot already holds for a barcode ID (crash recovery only)
// ---------------------------------------------------------------------------

const SCAN_TTL_MS = 2 * 60 * 1000;
const g = globalThis as unknown as { __wnScan?: { at: number; byExternalId: Map<string, WnProduct> } };

/**
 * `GET /products` has no external_id filter, so this walks the whole list (about 100 requests per 5,000 products) and
 * remembers the result for two minutes. It is only used for an item whose earlier push died before its product id was
 * saved; items never pushed before cannot be on Whatnot, so they skip it.
 */
export async function findProductByExternalId(api: WhatnotApi, externalId: string): Promise<WnProduct | null> {
  if (!g.__wnScan || Date.now() - g.__wnScan.at > SCAN_TTL_MS) {
    const byExternalId = new Map<string, WnProduct>();
    await api.scanProducts((p) => {
      if (p.external_id) byExternalId.set(p.external_id, p);
    });
    g.__wnScan = { at: Date.now(), byExternalId };
  }
  return g.__wnScan.byExternalId.get(externalId) ?? null;
}

export function forgetProductScan() {
  g.__wnScan = undefined;
}

// ---------------------------------------------------------------------------
// Push one item
// ---------------------------------------------------------------------------

export interface PushResult {
  itemId: string;
  ok: boolean;
  skipped?: boolean;
  /** Everything but publishing is done; Whatnot has not finished loading the photos yet. The item stays in the queue. */
  waiting?: boolean;
  error?: string;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** True once Whatnot holds at least one photo for the product. Looks twice, 2 seconds apart (loading usually takes about 2 seconds). */
async function photosArrived(api: WhatnotApi, productId: string, wait = sleep): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await wait(2000);
    const p = await api.getProductOrNull(productId);
    if (p && p.media.length > 0) return true;
  }
  return false;
}

export async function pushOne(itemId: string, deps: PushDeps): Promise<PushResult> {
  const before = await loadItem(itemId);
  const wasAttempted = before.pushStartedAt != null;
  const claimed = await prisma.wnItem.updateMany({
    where: { id: itemId, pushStatus: { in: ["QUEUED", "FAILED", "NONE"] }, status: { in: [...PUSHABLE] } },
    data: { pushStatus: "PUSHING", pushStartedAt: new Date(), pushError: null },
  });
  if (claimed.count === 0) return { itemId, ok: false, skipped: true };

  const item = await loadItem(itemId);
  try {
    const problems = pushProblems(toPushable(item), item.coverChoice !== "NONE");
    if (problems.length) throw new PushUserError(problems.join(" "));
    const pushable = toPushable(item);
    const profileId = await reducedProfileId(deps.api);
    const barcode = item.barcodeId!;

    let productId = item.whatnotProductId;
    let step = rank(item.pushStep);

    if (productId) {
      // The product may have been deleted in Whatnot by hand. Then it is created again from scratch.
      const there = await deps.api.getProductOrNull(productId);
      if (!there) {
        productId = null;
        step = 0;
        await prisma.wnItem.update({ where: { id: itemId }, data: { whatnotProductId: null, whatnotVariantId: null, pushStep: null } });
      }
    }
    if (!productId && wasAttempted) {
      const found = await findProductByExternalId(deps.api, barcode);
      if (found) {
        productId = found.id;
        step = Math.max(step, 1);
        await prisma.wnItem.update({ where: { id: itemId }, data: { whatnotProductId: productId, pushStep: "created" } });
      }
    }

    let created = false;
    if (!productId) {
      if (item.originalsDeletedAt) throw new PushUserError("This item's original photos were deleted, so it cannot be created on Whatnot again.");
      const media = await Promise.all(mediaKeys(item).map(async (m) => ({ url: await deps.photoUrl(m.key), alt: m.alt })));
      const product = await deps.api.createProduct(buildCreateBody(pushable, media, profileId));
      productId = product.id;
      created = true;
      step = 1;
      // Saved at once: if anything later fails, a retry finds the product instead of creating a second one.
      await prisma.wnItem.update({ where: { id: itemId }, data: { whatnotProductId: productId, pushStep: "created" } });
    } else {
      await deps.api.updateProduct(productId, buildUpdateBody(pushable, profileId));
    }

    let variantId = item.whatnotVariantId;
    if (!variantId || created || step < 2) {
      const variants = await deps.api.listVariants(productId);
      if (variants.length !== 1) throw new PushUserError(`Expected one variant on Whatnot, found ${variants.length}.`);
      variantId = variants[0].id;
    }
    await deps.api.patchVariants(productId, buildVariantPatch(variantId, { displayNumber: item.displayNumber!, barcodeId: barcode, price: item.price! }));
    if (step < 2) {
      step = 2;
      await prisma.wnItem.update({ where: { id: itemId }, data: { whatnotVariantId: variantId, pushStep: "variant" } });
    } else if (item.whatnotVariantId !== variantId) {
      await prisma.wnItem.update({ where: { id: itemId }, data: { whatnotVariantId: variantId } });
    }

    if (step < 3) {
      await deps.api.setQuantity(variantId, 1, `push-${barcode}-${variantId}-1`);
      step = 3;
      await prisma.wnItem.update({ where: { id: itemId }, data: { pushStep: "stocked" } });
    }
    if (step < 4) {
      // Whatnot refuses to publish a product with no photo, and loads photos in the background.
      if (!(await photosArrived(deps.api, productId, deps.wait))) {
        const since = item.pushWaitingSince ?? new Date();
        if (Date.now() - since.getTime() > MEDIA_WAIT_MS) {
          throw new PushUserError(
            "Whatnot could not load this item's photos (waited 10 minutes). Check that the photo links work from outside OlliePod: if your photo storage is private, the setup check on the Setup page will say. Press Retry to try again.",
          );
        }
        await prisma.wnItem.update({
          where: { id: itemId },
          data: { pushStatus: "QUEUED", pushStep: "stocked", pushRetryAt: new Date(Date.now() + MEDIA_RETRY_MS), pushWaitingSince: since, pushError: null },
        });
        return { itemId, ok: false, waiting: true };
      }
      await deps.api.makeAuction(productId);
      step = 4;
    }

    await prisma.wnItem.update({
      where: { id: itemId },
      data: {
        pushStatus: "PUSHED",
        pushStep: "published",
        pushError: null,
        pushRetryAt: null,
        pushWaitingSince: null,
        pushedAt: item.pushedAt ?? new Date(),
        whatnotSyncPending: false,
        whatnotSyncError: null,
        ...(item.status === "FINALIZED" ? { status: "PUSHED" } : {}),
      },
    });
    await markBatchPushedIfDone(item.batchId);
    return { itemId, ok: true };
  } catch (e) {
    const error = describePushError(e);
    await prisma.wnItem.update({ where: { id: itemId }, data: { pushStatus: "FAILED", pushError: error } });
    return { itemId, ok: false, error };
  }
}

async function markBatchPushedIfDone(batchId: string) {
  const left = await prisma.wnItem.count({ where: { batchId, status: "FINALIZED" } });
  if (left === 0) {
    const pushed = await prisma.wnItem.count({ where: { batchId, pushStatus: "PUSHED" } });
    if (pushed > 0) await prisma.wnBatch.updateMany({ where: { id: batchId, status: "FINALIZED" }, data: { status: "PUSHED" } });
  }
}

// ---------------------------------------------------------------------------
// Queue and run
// ---------------------------------------------------------------------------

export interface QueueResult {
  queued: number;
  notReady: { itemId: string; number: string | null; problems: string[] }[];
}

/**
 * Puts items in the queue. Items with something missing (no cover yet, no price) are not queued: they are listed with
 * the reason so nothing fails halfway. `includePushed` re-queues items already on Whatnot, which updates them.
 */
export async function queueForPush(scope: { batchId?: string; itemIds?: string[] }, opts: { includePushed?: boolean } = {}): Promise<QueueResult> {
  const statuses = opts.includePushed ? [...PUSHABLE] : (["FINALIZED"] as const);
  const items = await prisma.wnItem.findMany({
    where: {
      ...(scope.batchId ? { batchId: scope.batchId } : {}),
      ...(scope.itemIds ? { id: { in: scope.itemIds } } : {}),
      status: { in: [...statuses] },
      pushStatus: { in: opts.includePushed ? ["NONE", "FAILED", "PUSHED"] : ["NONE", "FAILED"] },
    },
    orderBy: [{ batchId: "asc" }, { stackPosition: "asc" }],
  });
  const ready: string[] = [];
  const notReady: QueueResult["notReady"] = [];
  for (const i of items) {
    const problems = pushProblems(i as unknown as PushableItem, i.coverChoice !== "NONE");
    if (problems.length) notReady.push({ itemId: i.id, number: i.displayNumber, problems });
    else ready.push(i.id);
  }
  if (ready.length) await prisma.wnItem.updateMany({ where: { id: { in: ready } }, data: { pushStatus: "QUEUED", pushError: null } });
  return { queued: ready.length, notReady };
}

export interface PushProgress {
  queued: number;
  pushing: number;
  pushed: number;
  failed: number;
  processedNow: number;
  failedNow: { itemId: string; error: string }[];
}

async function counts(scope: { batchId?: string }) {
  const rows = await prisma.wnItem.groupBy({
    by: ["pushStatus"],
    where: { ...(scope.batchId ? { batchId: scope.batchId } : {}), status: { in: [...PUSHABLE] } },
    _count: { _all: true },
  });
  const c = (s: string) => rows.find((r) => r.pushStatus === s)?._count._all ?? 0;
  return { queued: c("QUEUED"), pushing: c("PUSHING"), pushed: c("PUSHED"), failed: c("FAILED") };
}

/** Pushes the next few queued items. The page calls this again and again until nothing is queued. */
export async function runPushStep(deps: PushDeps, scope: { batchId?: string } = {}, limit = 4): Promise<PushProgress> {
  await prisma.wnItem.updateMany({
    where: { ...(scope.batchId ? { batchId: scope.batchId } : {}), pushStatus: "PUSHING", pushStartedAt: { lt: new Date(Date.now() - STALE_PUSH_MS) } },
    data: { pushStatus: "QUEUED" },
  });
  const next = await prisma.wnItem.findMany({
    where: {
      ...(scope.batchId ? { batchId: scope.batchId } : {}),
      pushStatus: "QUEUED",
      OR: [{ pushRetryAt: null }, { pushRetryAt: { lte: new Date() } }],
    },
    orderBy: [{ pushRetryAt: { sort: "asc", nulls: "first" } }, { batchId: "asc" }, { stackPosition: "asc" }],
    take: limit,
    select: { id: true },
  });
  const failedNow: PushProgress["failedNow"] = [];
  for (const { id } of next) {
    const r = await pushOne(id, deps);
    if (!r.ok && !r.skipped && !r.waiting) failedNow.push({ itemId: id, error: r.error ?? "Failed." });
  }
  return { ...(await counts(scope)), processedNow: next.length, failedNow };
}

export async function pushProgress(scope: { batchId?: string } = {}) {
  return counts(scope);
}

/** Retry button: puts a failed item back in the queue. */
export async function retryItem(itemId: string) {
  await prisma.wnItem.updateMany({ where: { id: itemId, pushStatus: "FAILED" }, data: { pushStatus: "QUEUED", pushError: null, pushRetryAt: null, pushWaitingSince: null } });
}

// ---------------------------------------------------------------------------
// Updates after the push (price, title, description): "needs update" items
// ---------------------------------------------------------------------------

export interface SyncResult {
  itemId: string;
  ok: boolean;
  error?: string;
}

/** Sends one item's current title, description, attributes and price to Whatnot. Photos are left alone. */
export async function syncOne(itemId: string, deps: PushDeps): Promise<SyncResult> {
  const item = await loadItem(itemId);
  try {
    if (!item.whatnotProductId) throw new PushUserError("The item is not on Whatnot yet.");
    const problems = pushProblems(toPushable(item), item.coverChoice !== "NONE");
    if (problems.length) throw new PushUserError(problems.join(" "));
    const profileId = await reducedProfileId(deps.api);
    await deps.api.updateProduct(item.whatnotProductId, buildUpdateBody(toPushable(item), profileId));
    let variantId = item.whatnotVariantId;
    if (!variantId) {
      const variants = await deps.api.listVariants(item.whatnotProductId);
      if (variants.length !== 1) throw new PushUserError(`Expected one variant on Whatnot, found ${variants.length}.`);
      variantId = variants[0].id;
    }
    await deps.api.patchVariants(item.whatnotProductId, buildVariantPatch(variantId, { displayNumber: item.displayNumber!, barcodeId: item.barcodeId!, price: item.price! }));
    await prisma.wnItem.update({ where: { id: itemId }, data: { whatnotVariantId: variantId, whatnotSyncPending: false, whatnotSyncError: null } });
    return { itemId, ok: true };
  } catch (e) {
    const error = describePushError(e);
    await prisma.wnItem.update({ where: { id: itemId }, data: { whatnotSyncError: error } });
    return { itemId, ok: false, error };
  }
}

/**
 * Sends the next few "needs update" items. `skip` holds ids that already failed in this run, so a refused edit
 * (item in a live show) is left pending for later instead of being tried over and over.
 */
export async function runSyncStep(deps: PushDeps, opts: { skip?: string[]; limit?: number } = {}) {
  const where = {
    whatnotSyncPending: true,
    whatnotProductId: { not: null },
    status: { notIn: ["SOLD", "DELETED"] as ("SOLD" | "DELETED")[] },
    ...(opts.skip?.length ? { id: { notIn: opts.skip } } : {}),
  };
  const items = await prisma.wnItem.findMany({ where, orderBy: { updatedAt: "asc" }, take: opts.limit ?? 6, select: { id: true } });
  const failed: SyncResult[] = [];
  let done = 0;
  for (const { id } of items) {
    const r = await syncOne(id, deps);
    if (r.ok) done++;
    else failed.push(r);
  }
  const remaining = await prisma.wnItem.count({ where: { whatnotSyncPending: true, whatnotProductId: { not: null }, status: { notIn: ["SOLD", "DELETED"] } } });
  return { done, failed, remaining };
}

// ---------------------------------------------------------------------------
// Whatnot's own copy of the photos, and deleting the originals (spec Phase 6 section 5)
// ---------------------------------------------------------------------------

export interface CopyCheck {
  itemId: string;
  ok: boolean;
  reason?: string;
}

/**
 * Reads the product back from Whatnot and checks that it holds its own copy of every photo we sent: each one is on a
 * Whatnot-hosted address and the first (the cover) can really be fetched. Records the time when it passes.
 */
export async function verifyWhatnotCopy(itemId: string, deps: PushDeps): Promise<CopyCheck> {
  const item = await loadItem(itemId);
  const fail = (reason: string): CopyCheck => ({ itemId, ok: false, reason });
  if (!item.whatnotProductId || item.pushStatus !== "PUSHED") return fail("The item is not on Whatnot yet.");
  let expected: number;
  try {
    expected = mediaKeys(item).length;
  } catch {
    return fail("The item's photos are not available to compare.");
  }
  const product = await deps.api.getProductOrNull(item.whatnotProductId);
  if (!product) return fail("Whatnot no longer has this product.");
  if (product.media.length < expected) return fail(`Whatnot holds ${product.media.length} of ${expected} photos so far (it may still be loading them).`);
  if (!product.media.every((m) => isWhatnotHostedImage(m.url))) return fail("A photo on Whatnot is not Whatnot's own copy.");
  try {
    const res = await (deps.fetchImpl ?? fetch)(product.media[0].url, { method: "HEAD" });
    if (!res.ok) return fail(`Whatnot's copy of the cover could not be read (status ${res.status}).`);
  } catch {
    return fail("Whatnot's copy of the cover could not be reached.");
  }
  await prisma.wnItem.update({ where: { id: itemId }, data: { whatnotCopyVerifiedAt: new Date() } });
  return { itemId, ok: true };
}

export type DeleteOriginalsResult = { ok: true; deleted: number } | { ok: false; reason: string };

/**
 * Deletes an item's original photos from B2. Blocked unless the item is pushed AND the copy check passes again right now
 * (the stored "verified" time alone is never enough). Reference copies and the generated cover are kept.
 */
export async function deleteOriginals(itemId: string, deps: PushDeps, remove: (keys: string[]) => Promise<void> = deleteListingObjects): Promise<DeleteOriginalsResult> {
  const item = await loadItem(itemId);
  if (item.originalsDeletedAt) return { ok: false, reason: "The originals were already deleted." };
  const fresh = await verifyWhatnotCopy(itemId, deps);
  const verdict = canDeleteOriginals({ pushed: item.pushStatus === "PUSHED" && !!item.whatnotProductId, whatnotCopyVerified: fresh.ok });
  if (!verdict.ok) return { ok: false, reason: fresh.ok ? verdict.reason : (fresh.reason ?? verdict.reason) };
  const all = await prisma.wnPhoto.findMany({ where: { itemId, kind: { not: "SEPARATOR" } }, select: { b2Key: true } });
  const keys = [...new Set(all.map((p) => p.b2Key))];
  await remove(keys);
  await prisma.wnItem.update({ where: { id: itemId }, data: { originalsDeletedAt: new Date() } });
  return { ok: true, deleted: keys.length };
}

// ---------------------------------------------------------------------------
// Setup check: can Whatnot load photos from our storage?
// ---------------------------------------------------------------------------

export type IngestCheck = { ok: true; seconds: number; host: string } | { ok: false; problem: string };

/**
 * Makes a throwaway draft product with the setup-check photo, waits for Whatnot to load it, and deletes the product.
 * It is never published and never put in a show, so nobody can see or buy it. Run it before the first real push.
 */
export async function checkWhatnotCanLoadPhotos(deps: PushDeps, photoKey: string): Promise<IngestCheck> {
  let productId: string | null = null;
  try {
    const profileId = await reducedProfileId(deps.api);
    const url = await deps.photoUrl(photoKey);
    const product = await deps.api.createProduct({
      title: "OlliePod photo check - DO NOT BUY",
      description: "Temporary product made by OlliePod's setup check. It is deleted a few seconds later.",
      external_id: `TEST-INGEST-${Date.now()}`,
      category: { id: "146" },
      attributes: [],
      media: [{ url, alt: "setup check" }],
      dimension_profile: { id: profileId },
    });
    productId = product.id;
    const started = Date.now();
    const wait = deps.wait ?? sleep;
    for (let i = 0; i < 15; i++) {
      await wait(2000);
      const got = await deps.api.getProductOrNull(productId);
      if (got && got.media.length > 0) {
        return { ok: true, seconds: Math.round((Date.now() - started) / 1000), host: new URL(got.media[0].url).hostname };
      }
    }
    return {
      ok: false,
      problem:
        "Whatnot could not load the test photo from your photo storage within 30 seconds. If the storage is private, make the bucket public and set B2_PUBLIC_URL in Vercel to its public address, then run this check again.",
    };
  } catch (e) {
    return { ok: false, problem: describePushError(e) };
  } finally {
    if (productId) await deps.api.deleteProduct(productId).catch(() => {});
  }
}
