// Cover pipeline against a real Postgres (see src/lib/listing/db.integration.test.ts for how to run).
// B2 is an in-memory stand-in and the image model is the fake provider, so nothing costs money.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const TEST_URL = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) {
    const u = new URL(url);
    if (!["127.0.0.1", "localhost"].includes(u.hostname) || !u.pathname.includes("test")) {
      throw new Error("TEST_DATABASE_URL must be a local database with 'test' in its name. These tests delete data.");
    }
    process.env.DATABASE_URL = url;
  }
  process.env.COVERS_FAKE = "1";
  return url;
});

const store = vi.hoisted(() => new Map<string, Buffer>());
const puts = vi.hoisted(() => [] as string[]);

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage", () => ({
  readListingPhoto: vi.fn(async (key: string) => {
    const b = store.get(key);
    if (!b) throw new Error(`no object ${key}`);
    return b;
  }),
  putListingObject: vi.fn(async (key: string, body: Uint8Array) => {
    puts.push(key);
    store.set(key, Buffer.from(body));
  }),
  listingObjectExists: vi.fn(async (key: string) => store.has(key)),
  listingPhotoUrl: vi.fn(async (key: string) => `mem://${key}`),
}));

import { prisma } from "@/lib/prisma";
import { createBatch, ensureListingSeeded, groupNewPhotos, registerPhoto } from "@/lib/listing/server";
import { approveItem, saveItem } from "@/lib/listing/review";
import { finalizeBatch } from "@/lib/listing/finalize";
import { changeSeries, changeType, type CardState } from "@/lib/listing/itemDefaults";
import { fakeProvider, type ImageProvider } from "./provider";
import { DEFAULT_PROMPT_V1 } from "./defaultPrompt";
import {
  CoverError,
  advanceCovers,
  approveCover,
  bakeoffChoices,
  batchCovers,
  chooseWinner,
  createBakeoff,
  currentPrompt,
  generateCover,
  generateUpgradedCover,
  getBakeoff,
  keepOriginalCover,
  listPromptVersions,
  rateCover,
  restorePromptVersion,
  savePromptVersion,
  summarize,
  undoCoverChoice,
} from "./server";

const memFetch = (async (url: string | URL | Request) => {
  const key = String(url).replace("mem://", "");
  const b = store.get(key);
  return b ? new Response(new Uint8Array(b), { status: 200 }) : new Response("missing", { status: 404 });
}) as typeof fetch;
const fake = fakeProvider(memFetch);

const blank: CardState = { seriesCode: null, typeKey: null, isNwt: false, accessoryKind: null, vintageKind: null, subCategory: null, condition: null, price: null };
const SAGE = { r: 0x7d, g: 0x8a, b: 0x6e };

/** A photo of a sage garment on a bed-coloured background. */
const garmentPhoto = async () =>
  sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: 0xb0, g: 0xa0, b: 0x90 } } })
    .composite([{ input: await sharp({ create: { width: 560, height: 800, channels: 3, background: SAGE } }).png().toBuffer(), left: 170, top: 200 }])
    .jpeg()
    .toBuffer();

async function finalizedBatch(n: number, specs: { typeKey: string; color: string; phrase: string }[] = []) {
  const batch = await createBatch(`covers ${n}`);
  const photo = await garmentPhoto();
  let t = Date.parse("2026-12-03T09:00:00Z");
  for (let i = 0; i < n; i++) {
    for (let p = 0; p < 4; p++) {
      const key = `listing/${batch.id}/orig/${i}-${p}.jpg`;
      store.set(key, photo);
      await registerPhoto({ batchId: batch.id, clientKey: key, b2Key: key, capturedAt: new Date((t += 1000)), fileName: key, isSeparator: false });
    }
    await registerPhoto({ batchId: batch.id, clientKey: `${batch.id}-sep${i}`, b2Key: "sep", capturedAt: new Date((t += 1000)), fileName: "sep", isSeparator: true });
  }
  await groupNewPhotos(batch.id);
  const items = await prisma.wnItem.findMany({ where: { batchId: batch.id }, orderBy: { stackPosition: "asc" } });
  for (const [i, it] of items.entries()) {
    const spec = specs[i] ?? { typeKey: "dresses", color: "Sage", phrase: "Sage Dress" };
    const s = changeType(changeSeries(blank, 500), spec.typeKey);
    await saveItem(it.id, { ...s, price: s.price ?? 12, brand: "Torrid", sizeRaw: "2", descPhrase: spec.phrase, color: spec.color, noFlaws: true });
    const r = await approveItem(it.id);
    if (!r.ok) throw new Error(r.problems.join(" "));
  }
  await finalizeBatch(batch.id);
  return { batchId: batch.id, itemIds: items.map((i) => i.id) };
}

async function runToEnd(ids: string[], provider: ImageProvider = fake) {
  for (let round = 0; round < 10; round++) {
    const st = await advanceCovers(ids, provider, 50);
    if (st.every((c) => c.status === "READY" || c.status === "FAILED")) return st;
  }
  throw new Error("covers did not finish");
}

describe.skipIf(!TEST_URL)("AI covers against a real database", { timeout: 120_000 }, () => {
  beforeEach(async () => {
    store.clear();
    puts.length = 0;
    await prisma.wnCover.deleteMany();
    await prisma.wnBakeoff.deleteMany();
    await prisma.wnPromptVersion.deleteMany();
    await prisma.wnPhoto.deleteMany();
    await prisma.wnItem.deleteMany();
    await prisma.wnBatch.deleteMany();
    await prisma.wnVoidedBarcode.deleteMany();
    await ensureListingSeeded();
    await prisma.wnSetting.update({ where: { id: "singleton" }, data: { nextBarcodeSeq: 1, coverCandidateKey: null } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("prompt: starts as Ollie's prompt, every save is a new version, unchanged saves do nothing, restore re-saves", async () => {
    const v1 = await currentPrompt();
    expect(v1).toMatchObject({ version: 1, text: DEFAULT_PROMPT_V1 });
    const v2 = await savePromptVersion(DEFAULT_PROMPT_V1 + "\nAlways show the back label.", "added back label line");
    expect(v2.version).toBe(2);
    expect((await savePromptVersion(v2.text)).id).toBe(v2.id); // no change, no new version
    const v3 = await restorePromptVersion(v1.id);
    expect(v3).toMatchObject({ version: 3, text: DEFAULT_PROMPT_V1, note: "Restored version 1" });
    expect((await listPromptVersions()).map((v) => v.version)).toEqual([3, 2, 1]);
    await expect(savePromptVersion("too short")).rejects.toThrow(CoverError);
  });

  it("bake-off: picks five varied items, runs every model on them, stores covers and scores them", async () => {
    await finalizedBatch(6, [
      { typeKey: "tops", color: "Red", phrase: "Red Tee" },
      { typeKey: "dresses", color: "Green", phrase: "Green Floral Tiered Dress" },
      { typeKey: "jeans", color: "Grey", phrase: "Grey Cutoff Shorts" },
      { typeKey: "sweaters", color: "Black", phrase: "Black Cardigan" },
      { typeKey: "tops", color: "Cream", phrase: "Cream Boucle Top" },
      { typeKey: "skirts", color: "Blue", phrase: "Blue Skirt" },
    ]);
    const { picked } = await bakeoffChoices();
    expect(picked.map((p) => p.reason)).toEqual(["busy print", "hardware or distressing", "very dark", "very light", "another garment type"]);

    const keys = ["gpt-image-2-medium", "nano-banana"];
    const bakeoff = await createBakeoff(picked.map((p) => p.item.id), keys);
    const view = await getBakeoff(bakeoff.id);
    expect(view!.bakeoff.covers).toHaveLength(10);
    expect(view!.bakeoff.covers.every((c) => c.status === "QUEUED" && !c.falRequestId)).toBe(true);

    const final = await runToEnd(view!.bakeoff.covers.map((c) => c.id));
    expect(final.every((c) => c.status === "READY")).toBe(true);
    const covers = await prisma.wnCover.findMany({ where: { bakeoffId: bakeoff.id } });
    for (const c of covers) {
      expect(c.b2Key).toMatch(new RegExp(`^listing/.+/covers/${c.id}\\.jpg$`));
      expect(store.has(c.b2Key!)).toBe(true);
      expect([c.width, c.height]).toEqual([1024, 1024]);
      expect(c.durationMs).toBeGreaterThanOrEqual(0);
      expect(c.colorDeltaE).not.toBeNull();
      expect(c.colorDeltaE!).toBeLessThan(10); // the stand-in keeps the colour, so the check says close
    }
    // Reference photos are made once per photo (3 per item) and reused by every model.
    expect(puts.filter((k) => k.includes("/refs/"))).toHaveLength(5 * 3);

    await rateCover(covers[0].id, 5);
    await rateCover(covers[1].id, 3);
    await expect(rateCover(covers[2].id, 6)).rejects.toThrow("1 to 5");
    const summary = summarize(await prisma.wnCover.findMany({ where: { bakeoffId: bakeoff.id } }), keys);
    expect(summary.map((s) => [s.key, s.ready, s.failed, s.pending, s.estCostUsd])).toEqual([
      ["gpt-image-2-medium", 5, 0, 0, 0.064],
      ["nano-banana", 5, 0, 0, 0.0398],
    ]);
    expect(summary.reduce((n, s) => n + s.rated, 0)).toBe(2);
  });

  it("a request the image service refuses, or that fails, ends FAILED with the reason", async () => {
    const { itemIds } = await finalizedBatch(2);
    const refusing: ImageProvider = { name: "x", submit: async () => { throw new Error("fal.ai 422: image_urls: invalid"); }, check: async () => ({ state: "queued" }) };
    const failing: ImageProvider = { name: "y", submit: async () => "req-1", check: async () => ({ state: "failed", error: "fal.ai 500: model crashed" }) };
    const b1 = await createBakeoff([itemIds[0]], ["flux-2"]);
    const [c1] = (await getBakeoff(b1.id))!.bakeoff.covers;
    await advanceCovers([c1.id], refusing);
    expect(await prisma.wnCover.findUniqueOrThrow({ where: { id: c1.id } })).toMatchObject({ status: "FAILED", error: "fal.ai 422: image_urls: invalid" });

    const b2 = await createBakeoff([itemIds[1]], ["flux-2"]);
    const [c2] = (await getBakeoff(b2.id))!.bakeoff.covers;
    await advanceCovers([c2.id], failing); // sends
    await advanceCovers([c2.id], failing); // checks
    expect(await prisma.wnCover.findUniqueOrThrow({ where: { id: c2.id } })).toMatchObject({ status: "FAILED", error: "fal.ai 500: model crashed" });
  });

  it("review: generate needs a chosen model; approve, keep original and undo set the item's cover choice", async () => {
    const { batchId, itemIds } = await finalizedBatch(2);
    await expect(generateCover(itemIds[0])).rejects.toThrow("Pick an image model in the bake-off first");

    const b = await createBakeoff([itemIds[0]], ["seedream-4.5"]);
    await chooseWinner(b.id, "seedream-4.5");
    expect((await prisma.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } })).coverCandidateKey).toBe("seedream-4.5");

    const cover = await generateCover(itemIds[0]);
    expect(cover.candidateKey).toBe("seedream-4.5");
    await expect(approveCover(cover.id)).rejects.toThrow("Only a finished cover can be approved");
    await runToEnd([cover.id]);
    await approveCover(cover.id);
    expect(await prisma.wnItem.findUniqueOrThrow({ where: { id: itemIds[0] } })).toMatchObject({ coverChoice: "GENERATED", approvedCoverId: cover.id });

    await keepOriginalCover(itemIds[1]);
    expect(await prisma.wnItem.findUniqueOrThrow({ where: { id: itemIds[1] } })).toMatchObject({ coverChoice: "ORIGINAL", approvedCoverId: null });
    await undoCoverChoice(itemIds[1]);
    expect((await prisma.wnItem.findUniqueOrThrow({ where: { id: itemIds[1] } })).coverChoice).toBe("NONE");

    const view = await batchCovers(batchId);
    expect(view!.items.map((i) => i.coverChoice)).toEqual(["GENERATED", "NONE"]);
    expect(view!.chosenKey).toBe("seedream-4.5");
  });

  it("regenerate at medium: one item steps up from the chosen low model; earlier tries stay approvable", async () => {
    const { batchId, itemIds } = await finalizedBatch(1);
    const b = await createBakeoff([itemIds[0]], ["gpt-image-2-low"]);
    await expect(generateUpgradedCover(itemIds[0])).rejects.toThrow("Pick an image model in the bake-off first");
    await chooseWinner(b.id, "gpt-image-2-low");

    const low = await generateCover(itemIds[0]);
    expect(low.candidateKey).toBe("gpt-image-2-low");
    await runToEnd([low.id]);
    const medium = await generateUpgradedCover(itemIds[0]);
    expect(medium).toMatchObject({ candidateKey: "gpt-image-2-medium", endpointId: "openai/gpt-image-2/edit", bakeoffId: null });
    expect(Number(medium.estCostUsd)).toBe(0.064);
    await runToEnd([medium.id]);
    // The chosen model is still low: the next plain regenerate uses it again.
    expect((await prisma.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } })).coverCandidateKey).toBe("gpt-image-2-low");

    // The earlier low try can still be approved, and stays on the screen even after six newer tries.
    await approveCover(low.id);
    for (let n = 0; n < 6; n++) await generateCover(itemIds[0]);
    const view = await batchCovers(batchId);
    const covers = view!.items[0].covers;
    expect(covers.map((c) => c.id)).toContain(low.id);
    expect(covers.map((c) => c.id)).not.toContain(medium.id); // only the newest six plus the approved one
    expect(covers).toHaveLength(7);

    // Models without a better setting offer no step-up.
    await chooseWinner(b.id, "nano-banana");
    await expect(generateUpgradedCover(itemIds[0])).rejects.toThrow("no better setting");
  });

  it("only numbered, unsold items get covers", async () => {
    const { itemIds } = await finalizedBatch(1);
    await prisma.wnItem.update({ where: { id: itemIds[0] }, data: { status: "SOLD" } });
    await expect(createBakeoff([itemIds[0]], ["flux-2"])).rejects.toThrow("numbered, unsold items");
  });
});
