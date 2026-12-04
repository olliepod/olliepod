import "server-only";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { listingObjectExists, listingPhotoUrl, putListingObject, readListingPhoto } from "@/lib/storage";
import { ensureListingSeeded, getSettings } from "@/lib/listing/server";
import { pickSampleItems } from "./autopick";
import { CANDIDATES, MAX_REFERENCE_PHOTOS, REFERENCE_MAX_SIDE, buildInput, candidateByKey, upgradeFor } from "./candidates";
import { coverColorDeltaE } from "./color";
import { DEFAULT_PROMPT_V1 } from "./defaultPrompt";
import { buildCoverPrompt } from "./prompt";
import { getProvider, type ImageProvider } from "./provider";

export class CoverError extends Error {}

/** Items whose cover can be made: numbered and not sold or deleted. */
const COVERABLE = ["FINALIZED", "PUSHED", "LISTED", "UNSOLD", "RETURNED"] as const;

// ---------------------------------------------------------------------------
// Prompt versions (spec Phase 6 section 2): an editable setting with history.
// ---------------------------------------------------------------------------

export async function ensurePromptSeeded() {
  const count = await prisma.wnPromptVersion.count();
  if (count === 0) {
    await prisma.wnPromptVersion.upsert({
      where: { version: 1 },
      update: {},
      create: { version: 1, text: DEFAULT_PROMPT_V1, note: "Ollie's ChatGPT catalog prompt (2026-12-03)" },
    });
  }
}

export async function currentPrompt() {
  await ensurePromptSeeded();
  return prisma.wnPromptVersion.findFirstOrThrow({ orderBy: { version: "desc" } });
}

export async function listPromptVersions() {
  await ensurePromptSeeded();
  return prisma.wnPromptVersion.findMany({ orderBy: { version: "desc" }, include: { _count: { select: { covers: true } } } });
}

/** Saves the prompt as a new version (the newest is used). Saving unchanged text does nothing. */
export async function savePromptVersion(text: string, note?: string | null) {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (clean.length < 20) throw new CoverError("The prompt is too short.");
  if (clean.length > 20000) throw new CoverError("The prompt is too long.");
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7340002::bigint)`;
    const latest = await tx.wnPromptVersion.findFirst({ orderBy: { version: "desc" } });
    if (latest && latest.text === clean) return latest;
    return tx.wnPromptVersion.create({ data: { version: (latest?.version ?? 0) + 1, text: clean, note: note?.trim() || null } });
  });
}

/** Brings an old version back by saving its text as the newest version (history is never rewritten). */
export async function restorePromptVersion(id: string) {
  const old = await prisma.wnPromptVersion.findUniqueOrThrow({ where: { id } });
  return savePromptVersion(old.text, `Restored version ${old.version}`);
}

// ---------------------------------------------------------------------------
// Reference photos: the cover photo first, then details, at 1024 px, stored once and reused.
// ---------------------------------------------------------------------------

/** Where an item's reference photos are stored at 1024 px: the cover photo first, then details. */
async function referenceKeys(itemId: string) {
  const item = await prisma.wnItem.findUniqueOrThrow({
    where: { id: itemId },
    include: { photos: { where: { deletedAt: null, kind: { not: "SEPARATOR" } }, orderBy: { position: "asc" } } },
  });
  const photos = [...item.photos.filter((p) => p.kind === "COVER"), ...item.photos.filter((p) => p.kind !== "COVER")].slice(0, MAX_REFERENCE_PHOTOS);
  if (photos.length === 0) throw new CoverError("This item has no photos.");
  return photos.map((p) => ({ original: p.b2Key, key: `listing/${item.batchId}/refs/${p.id}-${REFERENCE_MAX_SIDE}.jpg` }));
}

/** Items whose reference photos are being prepared right now, so parallel requests share the work. */
const preparing = new Map<string, Promise<string[]>>();

async function prepareReferences(itemId: string): Promise<string[]> {
  const refs = await referenceKeys(itemId);
  for (const r of refs) {
    if (await listingObjectExists(r.key)) continue;
    const small = await sharp(await readListingPhoto(r.original)).rotate().resize(REFERENCE_MAX_SIDE, REFERENCE_MAX_SIDE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    await putListingObject(r.key, small, "image/jpeg");
  }
  return refs.map((r) => r.key);
}

async function referenceUrls(itemId: string): Promise<string[]> {
  let job = preparing.get(itemId);
  if (!job) {
    job = prepareReferences(itemId).finally(() => preparing.delete(itemId));
    preparing.set(itemId, job);
  }
  return Promise.all((await job).map((k) => listingPhotoUrl(k)));
}

// ---------------------------------------------------------------------------
// Generating: a cover row is created QUEUED, then each check-in moves it along:
// submit -> queued/running -> READY (image stored in B2) or FAILED.
// ---------------------------------------------------------------------------

/** Creates a cover job for one item and one model. It is sent on the next check-in. */
export async function queueCover(itemId: string, candidateKey: string, bakeoffId?: string) {
  const candidate = candidateByKey(candidateKey);
  if (!candidate) throw new CoverError(`Unknown image model ${candidateKey}.`);
  const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemId } });
  if (!(COVERABLE as readonly string[]).includes(item.status)) throw new CoverError("Covers are made for numbered, unsold items.");
  const prompt = await currentPrompt();
  return prisma.wnCover.create({
    data: { itemId, candidateKey, endpointId: candidate.endpointId, promptVersionId: prompt.id, bakeoffId: bakeoffId ?? null, estCostUsd: candidate.estCostUsd },
  });
}

async function submitCover(coverId: string, provider: ImageProvider) {
  const cover = await prisma.wnCover.findUniqueOrThrow({ where: { id: coverId }, include: { item: true, promptVersion: true } });
  const candidate = candidateByKey(cover.candidateKey)!;
  try {
    const urls = await referenceUrls(cover.itemId);
    const prompt = buildCoverPrompt(cover.promptVersion.text, cover.item);
    const tags = { app: "olliepod", candidate: candidate.key, run: cover.bakeoffId ? "bakeoff" : "cover" };
    const requestId = await provider.submit(candidate.endpointId, buildInput(candidate, prompt, urls), tags);
    await prisma.wnCover.update({ where: { id: coverId }, data: { falRequestId: requestId } });
  } catch (e) {
    await prisma.wnCover.update({ where: { id: coverId }, data: { status: "FAILED", error: (e instanceof Error ? e.message : "Could not send the request.").slice(0, 500), completedAt: new Date() } });
  }
}

async function finishCover(coverId: string, image: { url?: string; bytes?: Buffer; contentType?: string }, inferenceMs?: number) {
  const cover = await prisma.wnCover.findUniqueOrThrow({ where: { id: coverId }, include: { item: true } });
  let bytes = image.bytes;
  let contentType = image.contentType;
  if (!bytes && image.url) {
    const res = await fetch(image.url);
    if (!res.ok) throw new CoverError(`Could not download the generated image (${res.status}).`);
    bytes = Buffer.from(await res.arrayBuffer());
    contentType ??= res.headers.get("content-type") ?? undefined;
  }
  if (!bytes) throw new CoverError("The generated image was empty.");
  const meta = await sharp(bytes).metadata();
  const ext = meta.format === "png" ? "png" : meta.format === "webp" ? "webp" : "jpg";
  const type = contentType && contentType.startsWith("image/") ? contentType : `image/${ext === "jpg" ? "jpeg" : ext}`;
  const key = `listing/${cover.item.batchId}/covers/${cover.id}.${ext}`;
  await putListingObject(key, bytes, type);

  let colorDeltaE: number | null = null;
  try {
    const [first] = await referenceKeys(cover.itemId);
    colorDeltaE = await coverColorDeltaE(await readListingPhoto(first.key), bytes);
  } catch {
    // The colour check is a hint; a failure here never blocks the cover.
  }
  await prisma.wnCover.update({
    where: { id: coverId },
    data: {
      status: "READY",
      b2Key: key,
      contentType: type,
      width: meta.width ?? null,
      height: meta.height ?? null,
      colorDeltaE,
      inferenceMs: inferenceMs ?? null,
      durationMs: Date.now() - cover.createdAt.getTime(),
      completedAt: new Date(),
      error: null,
    },
  });
}

/** Moves one cover along: send it if not sent yet, otherwise ask the image service how it is doing. */
export async function advanceCover(coverId: string, provider: ImageProvider = getProvider()) {
  const cover = await prisma.wnCover.findUniqueOrThrow({ where: { id: coverId } });
  if (cover.status === "READY" || cover.status === "FAILED") return cover.status;
  if (!cover.falRequestId) {
    await submitCover(coverId, provider);
    return (await prisma.wnCover.findUniqueOrThrow({ where: { id: coverId } })).status;
  }
  const st = await provider.check(cover.endpointId, cover.falRequestId);
  if (st.state === "queued" || st.state === "running") {
    if (st.state === "running" && cover.status !== "RUNNING") await prisma.wnCover.update({ where: { id: coverId }, data: { status: "RUNNING" } });
    return st.state === "running" ? "RUNNING" : cover.status;
  }
  if (st.state === "failed") {
    await prisma.wnCover.update({ where: { id: coverId }, data: { status: "FAILED", error: st.error.slice(0, 500), completedAt: new Date() } });
    return "FAILED";
  }
  try {
    await finishCover(coverId, st.image, st.inferenceMs);
    return "READY";
  } catch (e) {
    await prisma.wnCover.update({ where: { id: coverId }, data: { status: "FAILED", error: (e instanceof Error ? e.message : "Could not store the image.").slice(0, 500), completedAt: new Date() } });
    return "FAILED";
  }
}

/** Advances up to `limit` unfinished covers (the page calls this every few seconds). */
export async function advanceCovers(ids: string[], provider: ImageProvider = getProvider(), limit = 12) {
  const open = await prisma.wnCover.findMany({ where: { id: { in: ids }, status: { in: ["QUEUED", "RUNNING"] } }, orderBy: { createdAt: "asc" }, take: limit, select: { id: true } });
  let i = 0;
  const worker = async () => {
    while (i < open.length) await advanceCover(open[i++].id, provider);
  };
  await Promise.all([worker(), worker(), worker()]);
  return prisma.wnCover.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
}

// ---------------------------------------------------------------------------
// Bake-off (spec Phase 6 section 1)
// ---------------------------------------------------------------------------

/** The latest finalized batch's numbered items, and five varied ones picked from them. */
export async function bakeoffChoices() {
  const items = await prisma.wnItem.findMany({
    where: { status: { in: [...COVERABLE] }, displayNumber: { not: null }, photos: { some: { deletedAt: null } } },
    orderBy: [{ batch: { finalizedAt: "desc" } }, { stackPosition: "asc" }],
    take: 200,
    select: { id: true, displayNumber: true, title: true, typeKey: true, color: true, descPhrase: true, material: true, batchId: true },
  });
  const latestBatch = items[0]?.batchId;
  const pool = items.filter((i) => i.batchId === latestBatch);
  return { items, picked: pickSampleItems(pool.length >= 5 ? pool : items, 5) };
}

export async function createBakeoff(itemIds: string[], candidateKeys: string[]) {
  const ids = [...new Set(itemIds)].slice(0, 10);
  const keys = [...new Set(candidateKeys)].filter((k) => candidateByKey(k));
  if (ids.length === 0) throw new CoverError("Pick at least one item.");
  if (keys.length === 0) throw new CoverError("Pick at least one image model.");
  getProvider(); // fail early and plainly if the key is missing
  const bakeoff = await prisma.wnBakeoff.create({ data: { itemIds: ids, candidateKeys: keys } });
  for (const itemId of ids) for (const key of keys) await queueCover(itemId, key, bakeoff.id);
  return bakeoff;
}

export async function latestBakeoffId(): Promise<string | null> {
  return (await prisma.wnBakeoff.findFirst({ orderBy: { createdAt: "desc" }, select: { id: true } }))?.id ?? null;
}

export async function getBakeoff(id: string) {
  const bakeoff = await prisma.wnBakeoff.findUnique({ where: { id }, include: { covers: { orderBy: { createdAt: "asc" } } } });
  if (!bakeoff) return null;
  const items = await prisma.wnItem.findMany({
    where: { id: { in: bakeoff.itemIds } },
    include: { photos: { where: { deletedAt: null, kind: { not: "SEPARATOR" } }, orderBy: { position: "asc" }, take: 6 } },
  });
  return { bakeoff, items: bakeoff.itemIds.map((id) => items.find((i) => i.id === id)).filter((i): i is (typeof items)[number] => !!i) };
}

export async function rateCover(coverId: string, rating: number | null) {
  if (rating != null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw new CoverError("Rate from 1 to 5.");
  await prisma.wnCover.update({ where: { id: coverId }, data: { rating } });
}

/** Ollie picks the model; it is used for every cover from now on. */
export async function chooseWinner(bakeoffId: string, candidateKey: string) {
  if (!candidateByKey(candidateKey)) throw new CoverError("Unknown image model.");
  await ensureListingSeeded();
  await prisma.$transaction([
    prisma.wnBakeoff.update({ where: { id: bakeoffId }, data: { winnerKey: candidateKey, chosenAt: new Date() } }),
    prisma.wnSetting.update({ where: { id: "singleton" }, data: { coverCandidateKey: candidateKey } }),
  ]);
}

export interface CandidateSummary {
  key: string;
  ready: number;
  failed: number;
  pending: number;
  avgSeconds: number | null;
  estCostUsd: number;
  avgDeltaE: number | null;
  avgRating: number | null;
  rated: number;
}

/** Per-model scores for the bake-off table: speed, estimated cost, colour check, Ollie's rating. */
export function summarize(covers: { candidateKey: string; status: string; durationMs: number | null; colorDeltaE: number | null; rating: number | null }[], keys: string[]): CandidateSummary[] {
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return keys.map((key) => {
    const cs = covers.filter((c) => c.candidateKey === key);
    const ready = cs.filter((c) => c.status === "READY");
    const secs = avg(ready.map((c) => c.durationMs).filter((d): d is number => d != null).map((d) => d / 1000));
    const de = avg(ready.map((c) => c.colorDeltaE).filter((d): d is number => d != null));
    const ratings = ready.map((c) => c.rating).filter((r): r is number => r != null);
    return {
      key,
      ready: ready.length,
      failed: cs.filter((c) => c.status === "FAILED").length,
      pending: cs.filter((c) => c.status === "QUEUED" || c.status === "RUNNING").length,
      avgSeconds: secs == null ? null : Math.round(secs),
      estCostUsd: candidateByKey(key)?.estCostUsd ?? 0,
      avgDeltaE: de == null ? null : Math.round(de * 10) / 10,
      avgRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      rated: ratings.length,
    };
  });
}

// ---------------------------------------------------------------------------
// Review (spec Phase 6 section 3): approve, regenerate or keep the original.
// ---------------------------------------------------------------------------

/** A new cover for one item with the chosen model (also used for "Regenerate"). */
export async function generateCover(itemId: string) {
  const settings = await getSettings();
  if (!settings.coverCandidateKey) throw new CoverError("Pick an image model in the bake-off first.");
  getProvider();
  return queueCover(itemId, settings.coverCandidateKey);
}

/**
 * "Regenerate at medium" (decision 2026-12-04): a new cover for one item with the better setting of the
 * chosen model, for the odd cover that came out sloppy. The chosen model stays the default.
 */
export async function generateUpgradedCover(itemId: string) {
  const settings = await getSettings();
  if (!settings.coverCandidateKey) throw new CoverError("Pick an image model in the bake-off first.");
  const up = upgradeFor(settings.coverCandidateKey);
  if (!up) throw new CoverError("The chosen image model has no better setting to regenerate with.");
  getProvider();
  return queueCover(itemId, up.candidate.key);
}

export async function approveCover(coverId: string) {
  const cover = await prisma.wnCover.findUniqueOrThrow({ where: { id: coverId }, include: { item: true } });
  if (cover.status !== "READY" || !cover.b2Key) throw new CoverError("Only a finished cover can be approved.");
  if (!(COVERABLE as readonly string[]).includes(cover.item.status)) throw new CoverError("This item is sold or deleted.");
  await prisma.wnItem.update({ where: { id: cover.itemId }, data: { coverChoice: "GENERATED", approvedCoverId: cover.id } });
}

export async function keepOriginalCover(itemId: string) {
  await prisma.wnItem.update({ where: { id: itemId }, data: { coverChoice: "ORIGINAL", approvedCoverId: null } });
}

export async function undoCoverChoice(itemId: string) {
  await prisma.wnItem.update({ where: { id: itemId }, data: { coverChoice: "NONE", approvedCoverId: null } });
}

/** Everything the review screen shows for one batch, in stack order. */
export async function batchCovers(batchId: string) {
  const batch = await prisma.wnBatch.findUnique({ where: { id: batchId } });
  if (!batch) return null;
  const items = await prisma.wnItem.findMany({
    where: { batchId, status: { in: [...COVERABLE] } },
    orderBy: { stackPosition: "asc" },
    include: {
      photos: { where: { deletedAt: null, kind: { not: "SEPARATOR" } }, orderBy: { position: "asc" }, take: 1 },
      covers: { orderBy: { createdAt: "desc" }, take: 6 },
    },
  });
  // An approved cover older than the last six tries still belongs on the screen.
  const missing = items.filter((i) => i.approvedCoverId && !i.covers.some((c) => c.id === i.approvedCoverId)).map((i) => i.approvedCoverId!);
  if (missing.length) {
    const extra = await prisma.wnCover.findMany({ where: { id: { in: missing } } });
    for (const c of extra) items.find((i) => i.id === c.itemId)?.covers.push(c);
  }
  const settings = await getSettings();
  return { batch, items, chosenKey: settings.coverCandidateKey };
}

export { CANDIDATES };
