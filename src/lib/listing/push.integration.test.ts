// Phase 3 against a real Postgres and an in-memory Whatnot (src/lib/whatnot/fakeWhatnot.ts).
// Run like the other integration tests: see src/lib/listing/db.integration.test.ts.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_URL = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) {
    const u = new URL(url);
    if (!["127.0.0.1", "localhost"].includes(u.hostname) || !u.pathname.includes("test")) {
      throw new Error("TEST_DATABASE_URL must be a local database with 'test' in its name. These tests delete data.");
    }
    process.env.DATABASE_URL = url;
  }
  return url;
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage", () => ({
  listingPhotoUrl: vi.fn(async (key: string) => `https://b2.example/${key}`),
  deleteListingObjects: vi.fn(async () => {}),
}));

import { prisma } from "@/lib/prisma";
import { WhatnotApi } from "@/lib/whatnot/api";
import { FakeWhatnot } from "@/lib/whatnot/fakeWhatnot";
import { createBatch, ensureListingSeeded, groupNewPhotos, registerPhoto } from "./server";
import { approveItem, saveItem } from "./review";
import { finalizeBatch } from "./finalize";
import { applyMeasurements } from "./measureServer";
import { changeSeries, changeType, type CardState } from "./itemDefaults";
import { runBackup } from "@/lib/backup/server";
import { gunzipSync } from "node:zlib";
import {
  PUSH_STEPS,
  MEDIA_WAIT_MS,
  checkWhatnotCanLoadPhotos,
  deleteOriginals,
  forgetProductScan,
  mediaKeys,
  pushOne,
  queueForPush,
  retryItem,
  runPushStep,
  runSyncStep,
  verifyWhatnotCopy,
  type PushDeps,
} from "./push";
import {
  addEvergreenToShow,
  addItemsToShow,
  agingItems,
  bulkPriceChange,
  findEvergreenCandidates,
  linkEvergreen,
  listEvergreen,
  readdToShow,
  refreshShows,
  reupRandomPull,
  setPrice,
  showCandidates,
  unsoldForShow,
} from "./shows";

const blank: CardState = { seriesCode: null, typeKey: null, isNwt: false, accessoryKind: null, vintageKind: null, subCategory: null, condition: null, price: null };

let fake: FakeWhatnot;
let deps: PushDeps;
let fetchedUrls: string[];

function freshDeps() {
  fake = new FakeWhatnot();
  fetchedUrls = [];
  deps = {
    api: new WhatnotApi(fake.client()),
    photoUrl: async (key) => `https://b2.example/${key}`,
    wait: async () => {},
    fetchImpl: (async (url: string | URL | Request) => {
      fetchedUrls.push(String(url));
      return new Response(null, { status: 200 });
    }) as typeof fetch,
  };
}

/** A finalized batch of n dresses (four photos each), numbered 501.. in stack order. */
async function finalizedBatch(n: number) {
  const batch = await createBatch(`push ${n}`);
  let t = Date.parse("2026-12-04T09:00:00Z");
  for (let i = 0; i < n; i++) {
    for (let p = 0; p < 4; p++) {
      const key = `listing/${batch.id}/orig/${i}-${p}.jpg`;
      await registerPhoto({ batchId: batch.id, clientKey: key, b2Key: key, capturedAt: new Date((t += 1000)), fileName: key, isSeparator: false });
    }
    await registerPhoto({ batchId: batch.id, clientKey: `${batch.id}-sep${i}`, b2Key: "sep", capturedAt: new Date((t += 1000)), fileName: "sep", isSeparator: true });
  }
  await groupNewPhotos(batch.id);
  const items = await prisma.wnItem.findMany({ where: { batchId: batch.id }, orderBy: { stackPosition: "asc" } });
  for (const [i, it] of items.entries()) {
    const s = changeType(changeSeries(blank, 500), "dresses");
    await saveItem(it.id, { ...s, price: 12, brand: "Torrid", sizeRaw: "2", descPhrase: `Dress ${i + 1}`, color: "Black", noFlaws: true });
    const r = await approveItem(it.id);
    if (!r.ok) throw new Error(r.problems.join(" "));
  }
  await finalizeBatch(batch.id);
  const final = await prisma.wnItem.findMany({ where: { batchId: batch.id }, orderBy: { stackPosition: "asc" } });
  return { batchId: batch.id, ids: final.map((i) => i.id) };
}

/** Gives every item a cover choice: even positions keep the original photo, odd ones get an approved AI cover. */
async function chooseCovers(ids: string[], mode: "mixed" | "original" = "mixed") {
  let prompt = await prisma.wnPromptVersion.findFirst();
  if (!prompt) prompt = await prisma.wnPromptVersion.create({ data: { version: 1, text: "prompt text for tests only" } });
  for (const [i, id] of ids.entries()) {
    if (mode === "mixed" && i % 2 === 1) {
      const cover = await prisma.wnCover.create({
        data: { itemId: id, candidateKey: "gpt-image-2-low", endpointId: "x", promptVersionId: prompt.id, status: "READY", b2Key: `listing/covers/${id}.jpg` },
      });
      await prisma.wnItem.update({ where: { id }, data: { coverChoice: "GENERATED", approvedCoverId: cover.id } });
    } else {
      await prisma.wnItem.update({ where: { id }, data: { coverChoice: "ORIGINAL" } });
    }
  }
}

async function pushAll(batchId: string) {
  for (let round = 0; round < 20; round++) {
    const p = await runPushStep(deps, { batchId }, 4);
    if (p.queued === 0 && p.pushing === 0) return p;
  }
  throw new Error("push did not finish");
}

describe.skipIf(!TEST_URL)("push to Whatnot, shows, evergreen, prices (real database, fake Whatnot)", { timeout: 120_000 }, () => {
  beforeEach(async () => {
    freshDeps();
    forgetProductScan();
    await prisma.wnShowItem.deleteMany();
    await prisma.wnShow.deleteMany();
    await prisma.wnEvergreen.deleteMany();
    await prisma.wnCover.deleteMany();
    await prisma.wnPromptVersion.deleteMany();
    await prisma.wnPhoto.deleteMany();
    await prisma.wnItem.deleteMany();
    await prisma.wnBatch.deleteMany();
    await prisma.wnVoidedBarcode.deleteMany();
    await ensureListingSeeded();
    await prisma.wnSetting.update({ where: { id: "singleton" }, data: { nextBarcodeSeq: 1, reducedProfileId: null } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("pushes items with the spec's fields, cover first, and a second run updates instead of duplicating", async () => {
    const { batchId, ids } = await finalizedBatch(4);
    await chooseCovers(ids);
    const q = await queueForPush({ batchId });
    expect(q).toMatchObject({ queued: 4, notReady: [] });
    const done = await pushAll(batchId);
    expect(done).toMatchObject({ pushed: 4, failed: 0, queued: 0 });

    expect(fake.products.size).toBe(4);
    const items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    for (const item of items) {
      expect(item).toMatchObject({ status: "PUSHED", pushStatus: "PUSHED", pushStep: "published", pushError: null });
      const p = fake.products.get(item.whatnotProductId!)!;
      expect(p).toMatchObject({
        title: item.title,
        external_id: item.barcodeId,
        category: { id: "146" },
        dimension_profile: { id: "3726209" }, // Reduced, looked up by name
        hazardous_material: "not_hazardous",
        transaction_type: "auction",
      });
      expect(p.variant).toMatchObject({ sku: item.displayNumber, external_id: item.barcodeId, price: "12.00", quantity: 1 });
      expect(p.attributes).toContainEqual({ id: "73", value: "Pre-owned - Good" });
      expect(item.whatnotVariantId).toBe(p.variant.id);
    }
    // Cover first: odd positions lead with their AI cover, then all four original photos; even ones lead with the cover photo.
    const media = (i: number) => fake.products.get(items[i].whatnotProductId!)!.media.map((m) => m.source);
    expect(media(1)[0]).toBe(`https://b2.example/listing/covers/${items[1].id}.jpg`);
    expect(media(1)).toHaveLength(5);
    expect(media(0)).toHaveLength(4);
    expect(new Set(media(0)).size).toBe(4); // the cover photo is not repeated
    expect((await prisma.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } })).reducedProfileId).toBe("3726209");
    expect((await prisma.wnBatch.findUniqueOrThrow({ where: { id: batchId } })).status).toBe("PUSHED");

    // Second run: queue everything again. Updates only; no new products, no photos sent again.
    const before = fake.calls.length;
    expect((await queueForPush({ batchId }, { includePushed: true })).queued).toBe(4);
    await pushAll(batchId);
    expect(fake.products.size).toBe(4);
    const second = fake.calls.slice(before);
    expect(second.filter((c) => c.method === "POST" && c.path === "/products")).toHaveLength(0);
    expect(second.filter((c) => c.method === "PATCH" && /^\/products\/\d+$/.test(c.path))).toHaveLength(4);
    expect(second.filter((c) => c.method === "PATCH" && /^\/products\/\d+$/.test(c.path)).every((c) => !(c.body as Record<string, unknown>).media)).toBe(true);
    expect(second.some((c) => c.path === "/merchandising/products/" + items[0].whatnotProductId)).toBe(false);
  });

  it("does not queue items that are not ready, and says why", async () => {
    const { batchId, ids } = await finalizedBatch(3);
    await chooseCovers(ids.slice(0, 2), "original"); // the third has no cover choice
    await prisma.wnItem.update({ where: { id: ids[1] }, data: { price: null } });
    const q = await queueForPush({ batchId });
    expect(q.queued).toBe(1);
    expect(q.notReady.map((n) => n.problems.join(" "))).toEqual([expect.stringMatching(/no price/), expect.stringMatching(/cover photo/)]);
    // Unqueued items stay as they were: never FAILED, never pushed.
    const items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    expect(items.map((i) => i.pushStatus)).toEqual(["QUEUED", "NONE", "NONE"]);
  });

  it("a failure shows the error, keeps the product id, and Retry finishes without a second product", async () => {
    const { batchId, ids } = await finalizedBatch(2);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    fake.failNext("POST", /^\/inventory\/set/, 500, { type: "server-error", title: "Server error", status: 500 }, 2); // the client retries once, so fail twice
    const p = await runPushStep(deps, { batchId }, 4);
    expect(p).toMatchObject({ pushed: 1, failed: 1 });
    expect(p.failedNow).toHaveLength(1);

    const failed = await prisma.wnItem.findFirstOrThrow({ where: { batchId, pushStatus: "FAILED" } });
    expect(failed.pushError).toMatch(/500/);
    expect(failed.pushStep).toBe("variant"); // got as far as the variant
    expect(failed.whatnotProductId).not.toBeNull();
    expect(failed.status).toBe("FINALIZED");
    expect(fake.products.size).toBe(2);

    await retryItem(failed.id);
    await pushAll(batchId);
    const after = await prisma.wnItem.findUniqueOrThrow({ where: { id: failed.id } });
    expect(after).toMatchObject({ pushStatus: "PUSHED", pushError: null, status: "PUSHED", whatnotProductId: failed.whatnotProductId });
    expect(fake.products.size).toBe(2); // resumed, not duplicated
    expect(fake.byExternalId(failed.barcodeId!)).toHaveLength(1);
    expect(fake.callsTo("POST", /^\/products$/)).toHaveLength(2);
  });

  it("an item whose earlier push died before its id was saved is found by barcode ID, not created twice", async () => {
    const { batchId, ids } = await finalizedBatch(1);
    await chooseCovers(ids, "original");
    const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } });
    // Whatnot has the product (created by the crashed push) but the app never saved its id.
    for (let i = 0; i < 7; i++) fake.seed({ title: `old product ${i}` });
    const orphan = fake.seed({ title: item.title!, external_id: item.barcodeId!, description: item.description ?? undefined, media: [{ id: "m1", url: "https://images.whatnot.com/x.jpg", alt: null }] });
    await prisma.wnItem.update({ where: { id: ids[0] }, data: { pushStatus: "FAILED", pushStartedAt: new Date(), pushError: "timed out" } });
    await queueForPush({ batchId, itemIds: [ids[0]] });
    await pushAll(batchId);
    const after = await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(after.whatnotProductId).toBe(orphan.id);
    expect(after.pushStatus).toBe("PUSHED");
    expect(fake.byExternalId(item.barcodeId!)).toHaveLength(1);
    expect(fake.callsTo("POST", /^\/products$/)).toHaveLength(0);
  });

  it("a fresh item never triggers the full product scan", async () => {
    const { batchId, ids } = await finalizedBatch(2);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    expect(fake.callsTo("GET", /^\/products\?/)).toHaveLength(0);
  });

  it("a product deleted in Whatnot by hand is created again on the next push", async () => {
    const { batchId, ids } = await finalizedBatch(1);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    const first = await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } });
    fake.products.delete(first.whatnotProductId!);
    await queueForPush({ batchId }, { includePushed: true });
    await pushAll(batchId);
    const again = await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(again.whatnotProductId).not.toBe(first.whatnotProductId);
    expect(fake.products.size).toBe(1);
    expect(again.pushError).toBeNull();
    expect(again.pushStatus).toBe("PUSHED");
  });

  it("fails loudly when the Reduced shipping profile is missing", async () => {
    const { batchId, ids } = await finalizedBatch(1);
    await chooseCovers(ids, "original");
    fake.profiles = fake.profiles.filter((p) => p.name !== "Reduced");
    await queueForPush({ batchId });
    await runPushStep(deps, { batchId });
    const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(item.pushStatus).toBe("FAILED");
    expect(item.pushError).toMatch(/"Reduced" was not found/);
    expect(fake.products.size).toBe(0);
  });

  it("two pushes of the same item at once create one product", async () => {
    const { batchId, ids } = await finalizedBatch(1);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    const [a, b] = await Promise.all([pushOne(ids[0], deps), pushOne(ids[0], deps)]);
    expect([a.skipped, b.skipped].filter(Boolean)).toHaveLength(1);
    expect(fake.products.size).toBe(1);
  });

  it("edits after the push are sent as 'needs update'; a live show holds them back and they go through later", async () => {
    const { batchId, ids } = await finalizedBatch(2);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    const items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });

    // Measurements: title and description change in the app and the item is marked for update.
    await applyMeasurements([{ itemId: items[0].id, fields: { ptp: 24 } }]);
    // A price change on both.
    expect(await setPrice([items[0].id, items[1].id], 15)).toEqual({ changed: 2, toSend: 2 });
    expect((await prisma.wnItem.findMany({ where: { batchId } })).every((i) => i.whatnotSyncPending)).toBe(true);

    // Item 2 is in a live show: Whatnot refuses the edit.
    fake.shows.push({ id: "live-1", title: "Live now", status: "live", visibility: "public", scheduled_start_at: null, ended_at: null });
    fake.products.get(items[1].whatnotProductId!)!.shows.push("live-1");

    const r = await runSyncStep(deps);
    expect(r.done).toBe(1);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0].error).toMatch(/live show/);
    expect(r.remaining).toBe(1);
    const p0 = fake.products.get(items[0].whatnotProductId!)!;
    expect(p0.title).toContain('PTP 24"');
    expect(p0.variant.price).toBe("15.00");
    const stuck = await prisma.wnItem.findUniqueOrThrow({ where: { id: items[1].id } });
    expect(stuck).toMatchObject({ whatnotSyncPending: true, price: 15 });
    expect(stuck.whatnotSyncError).toMatch(/live show/);

    // The loop does not retry the same refused item in one run.
    expect((await runSyncStep(deps, { skip: [items[1].id] })).done).toBe(0);

    // The show ends; the next try goes through.
    fake.products.get(items[1].whatnotProductId!)!.shows = [];
    const later = await runSyncStep(deps);
    expect(later).toMatchObject({ done: 1, remaining: 0 });
    expect(fake.products.get(items[1].whatnotProductId!)!.variant.price).toBe("15.00");
    expect((await prisma.wnItem.findUniqueOrThrow({ where: { id: items[1].id } })).whatnotSyncError).toBeNull();
  });

  it("show builder: adds, warns about duplicates, refuses finished shows, filters", async () => {
    const { batchId, ids } = await finalizedBatch(4);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    const shows = await refreshShows(deps.api);
    const show = shows.find((s) => s.title === "OlliePod TEST 1")!;

    const first = await addItemsToShow(show.id, ids.slice(0, 3), deps);
    expect(first.map((r) => r.outcome)).toEqual(["added", "added", "added"]);
    const items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    expect(items.map((i) => i.status)).toEqual(["LISTED", "LISTED", "LISTED", "PUSHED"]);
    expect(fake.products.get(items[0].whatnotProductId!)!.shows).toEqual(["show-1"]);

    const again = await addItemsToShow(show.id, ids, deps);
    expect(again.map((r) => r.outcome)).toEqual(["already", "already", "already", "added"]);
    expect(fake.callsTo("POST", /merchandising/).filter((c) => (c.body as { shows?: unknown }).shows)).toHaveLength(4); // no repeat call for duplicates

    const cands = await showCandidates(show.id, { seriesCode: 500 });
    expect(cands).toHaveLength(4);
    expect(cands.every((c) => c.inShow)).toBe(true);
    expect(await showCandidates(show.id, { seriesCode: 600 })).toHaveLength(0);
    expect(await showCandidates(show.id, { size: "2X" })).toHaveLength(4);
    expect(await showCandidates(show.id, { olderThanDays: 5 })).toHaveLength(0);
    expect(await showCandidates(show.id, { newerThanDays: 5 })).toHaveLength(4);

    // Not-yet-pushed items are skipped, not failed.
    const { ids: more } = await finalizedBatch(1);
    expect((await addItemsToShow(show.id, more, deps))[0].outcome).toBe("skipped");

    fake.shows[0].status = "ended";
    await refreshShows(deps.api);
    await expect(addItemsToShow(show.id, ids, deps)).rejects.toThrow(/already finished/);
  });

  it("evergreen: link once, never numbered, re-up 000A to 1000, add all to a show in one go", async () => {
    const d300 = fake.seed({ title: "300 | OUTERWEAR DIVIDER" });
    const pull = fake.seed({ title: "000A | Random Pull $5" });
    const item = fake.seed({ title: "412 | numbered", external_id: "OP000123" });
    fake.seed({ title: "Unrelated" });

    const found = await findEvergreenCandidates(deps.api);
    expect(found.map((f) => [f.slot, f.title])).toEqual([["300", "300 | OUTERWEAR DIVIDER"], ["000A", "000A | Random Pull $5"]]); // 412 starts with a number but is app-made
    expect((await findEvergreenCandidates(deps.api, "unrelated")).map((f) => f.title)).toContain("Unrelated");

    await expect(linkEvergreen(deps.api, "300", item.id)).rejects.toThrow(/numbered items/);
    await expect(linkEvergreen(deps.api, "300", "999")).rejects.toThrow(/no product/);
    await expect(linkEvergreen(deps.api, "950", d300.id)).rejects.toThrow(/Unknown slot/);
    await linkEvergreen(deps.api, "300", d300.id);
    await linkEvergreen(deps.api, "000A", pull.id);
    await expect(linkEvergreen(deps.api, "400", d300.id)).rejects.toThrow(/already linked as 300/);
    expect((await listEvergreen()).filter((e) => e.linked).map((e) => e.slot)).toEqual(["300", "000A"]);
    expect(await prisma.wnItem.count()).toBe(0); // linking creates no numbered item

    await expect(reupRandomPull(deps.api)).resolves.toBe(1000);
    expect(pull.variant.quantity).toBe(1000);
    pull.variant.quantity = 37; // sold down during a show
    await reupRandomPull(deps.api);
    expect(pull.variant.quantity).toBe(1000);

    // Evergreen products are already published (auctions) in Whatnot; the fake needs that to accept a show.
    d300.transaction_type = "auction";
    pull.transaction_type = "auction";
    const show = (await refreshShows(deps.api)).find((s) => s.title === "OlliePod TEST 2")!;
    expect((await addEvergreenToShow(show.id, deps)).map((r) => [r.slot, r.outcome])).toEqual([["000A", "added"], ["300", "added"]]);
    expect((await addEvergreenToShow(show.id, deps)).map((r) => r.outcome)).toEqual(["already", "already"]);
    expect(d300.shows).toEqual(["show-2"]);
  });

  it("end of show: unsold items go back to UNSOLD and one button re-adds them; sold-looking items are held back", async () => {
    const { batchId, ids } = await finalizedBatch(4);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    const [s1, s2] = (await refreshShows(deps.api)).filter((s) => s.title.startsWith("OlliePod TEST")).sort((a, b) => a.title.localeCompare(b.title));
    await addItemsToShow(s1.id, ids, deps);

    // Item 1 sold: Whatnot's stock is 0 (Phase 5 will also mark it SOLD in the app).
    const items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    fake.products.get(items[0].whatnotProductId!)!.variant.quantity = 0;
    // Item 2 is marked sold in the app.
    await prisma.wnItem.update({ where: { id: ids[1] }, data: { status: "SOLD" } });

    fake.shows[0].status = "ended";
    await refreshShows(deps.api);
    expect((await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } })).map((i) => i.status)).toEqual(["UNSOLD", "SOLD", "UNSOLD", "UNSOLD"]);

    const unsold = await unsoldForShow(s1.id);
    expect(unsold.map((u) => u.id)).toEqual([ids[0], ids[2], ids[3]]); // never the sold one

    const res = await readdToShow(s2.id, unsold.map((u) => u.id), deps);
    expect(res.map((r) => r.outcome)).toEqual(["no-stock", "added", "added"]);
    expect(fake.products.get(items[2].whatnotProductId!)!.shows).toEqual(["show-1", "show-2"]);
    expect(fake.products.get(items[0].whatnotProductId!)!.shows).toEqual(["show-1"]); // the 0-stock one was not added
    expect((await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } })).map((i) => i.status)).toEqual(["UNSOLD", "SOLD", "LISTED", "LISTED"]);

    // Ollie names the held-back item: it is restocked to 1 and added.
    const forced = await readdToShow(s2.id, [ids[0]], deps, [ids[0]]);
    expect(forced[0].outcome).toBe("restocked");
    expect(fake.products.get(items[0].whatnotProductId!)!.variant.quantity).toBe(1);

    // Running it twice adds nothing twice.
    expect((await readdToShow(s2.id, unsold.map((u) => u.id), deps)).map((r) => r.outcome)).toEqual(["already", "already", "already"]);
  });

  it("an item in a still-upcoming show is not marked unsold when another show ends", async () => {
    const { batchId, ids } = await finalizedBatch(2);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    const [s1, s2] = (await refreshShows(deps.api)).filter((s) => s.title.startsWith("OlliePod TEST")).sort((a, b) => a.title.localeCompare(b.title));
    await addItemsToShow(s1.id, ids, deps);
    await addItemsToShow(s2.id, [ids[0]], deps);
    fake.shows[0].status = "ended";
    await refreshShows(deps.api);
    const st = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    expect(st.map((i) => i.status)).toEqual(["LISTED", "UNSOLD"]);
  });

  it("prices: single, $2 clearance stays $2, bulk set and adjust by series or type, never below $1, sold items untouched", async () => {
    const { batchId, ids } = await finalizedBatch(3);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    await expect(setPrice(ids, 0)).rejects.toThrow(/whole number/);
    await expect(setPrice(ids, 2.5)).rejects.toThrow(/whole number/);

    await setPrice([ids[0]], 2); // clearance
    await prisma.wnItem.update({ where: { id: ids[2] }, data: { status: "SOLD" } });
    const r = await bulkPriceChange({ seriesCode: 500 }, { mode: "adjust", dollars: -5 });
    expect(r).toEqual({ changed: 2, toSend: 2 }); // $12 -> $7; the $2 one floors at $1; the sold one is untouched
    const prices = (await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } })).map((i) => i.price);
    expect(prices).toEqual([1, 7, 12]);
    await bulkPriceChange({ typeKey: "dresses" }, { mode: "set", price: 9 });
    expect((await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } })).map((i) => i.price)).toEqual([9, 9, 12]);
    await expect(bulkPriceChange({}, { mode: "set", price: 5 })).rejects.toThrow(/series or an item type/);

    await runSyncStep(deps, { limit: 10 });
    const items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    expect(fake.products.get(items[0].whatnotProductId!)!.variant.price).toBe("9.00");
    expect(fake.products.get(items[2].whatnotProductId!)!.variant.price).toBe("12.00");
  });

  it("aging list: items listed longer than N days, oldest first", async () => {
    const { batchId, ids } = await finalizedBatch(3);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    const day = 24 * 3600 * 1000;
    await prisma.wnItem.update({ where: { id: ids[0] }, data: { pushedAt: new Date(Date.now() - 45 * day) } });
    await prisma.wnItem.update({ where: { id: ids[1] }, data: { pushedAt: new Date(Date.now() - 31 * day) } });
    await prisma.wnItem.update({ where: { id: ids[2] }, data: { pushedAt: new Date(Date.now() - 5 * day) } });
    const old = await agingItems(30);
    expect(old.map((o) => [o.id, o.daysListed])).toEqual([[ids[0], 45], [ids[1], 31]]);
    expect(await agingItems(60)).toHaveLength(0);
    await prisma.wnItem.update({ where: { id: ids[0] }, data: { status: "SOLD" } });
    expect((await agingItems(30)).map((o) => o.id)).toEqual([ids[1]]);
  });

  it("photos: Whatnot's own copy is verified before anything is deleted; deletion is blocked when verification fails", async () => {
    const { batchId, ids } = await finalizedBatch(2);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    await pushAll(batchId);
    const removed: string[][] = [];
    const remove = async (keys: string[]) => void removed.push(keys);

    // Whatnot is still holding some of the photos back: blocked.
    const product0 = fake.products.get((await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } })).whatnotProductId!)!;
    const loaded0 = product0.media.splice(0);
    let r = await deleteOriginals(ids[0], deps, remove);
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toMatch(/0 of 4 photos/);
    expect(removed).toHaveLength(0);

    product0.media.push(...loaded0);
    expect(await verifyWhatnotCopy(ids[0], deps)).toMatchObject({ ok: true });
    expect((await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } })).whatnotCopyVerifiedAt).not.toBeNull();
    expect(fetchedUrls[0]).toMatch(/^https:\/\/images\.whatnot\.com\//);

    // A stored "verified" time is not enough: if the copy cannot be read now, nothing is deleted.
    const unreadable: PushDeps = { ...deps, fetchImpl: (async () => new Response(null, { status: 404 })) as typeof fetch };
    r = await deleteOriginals(ids[0], unreadable, remove);
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toMatch(/could not be read/);
    expect(removed).toHaveLength(0);

    // A photo that is not Whatnot's own copy blocks it too.
    const p1 = fake.products.get((await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[1] } })).whatnotProductId!)!;
    p1.media[0].url = "https://s3.us-west-004.backblazeb2.com/x.jpg";
    expect(await deleteOriginals(ids[1], deps, remove)).toMatchObject({ ok: false });

    // An item that is not on Whatnot at all.
    const { ids: unpushed } = await finalizedBatch(1);
    expect(await deleteOriginals(unpushed[0], deps, remove)).toMatchObject({ ok: false });

    // All checks pass: the item's original photos (and only those) are deleted, once.
    const ok = await deleteOriginals(ids[0], deps, remove);
    expect(ok).toEqual({ ok: true, deleted: 4 });
    expect(removed).toHaveLength(1);
    expect(removed[0].every((k) => k.startsWith("listing/") && k.includes("/orig/0-"))).toBe(true);
    expect(await deleteOriginals(ids[0], deps, remove)).toMatchObject({ ok: false, reason: expect.stringMatching(/already/) });
    // A product that was deleted in Whatnot cannot be recreated once its originals are gone.
    fake.products.delete(fake.byExternalId((await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } })).barcodeId!)[0].id);
    await queueForPush({ batchId, itemIds: [ids[0]] }, { includePushed: true });
    await runPushStep(deps, { batchId });
    expect((await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } })).pushError).toMatch(/original photos were deleted/);
  });

  it("Whatnot has not loaded the photos yet: the item waits in the queue, is not published, and goes through when they arrive", async () => {
    const { batchId, ids } = await finalizedBatch(2);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    fake.holdMedia = true;
    const first = await runPushStep(deps, { batchId });
    expect(first).toMatchObject({ pushed: 0, failed: 0, queued: 2, processedNow: 2, failedNow: [] });
    let items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    for (const i of items) {
      expect(i).toMatchObject({ pushStatus: "QUEUED", pushStep: "stocked", status: "FINALIZED", pushError: null });
      expect(i.pushRetryAt).not.toBeNull();
      expect(fake.products.get(i.whatnotProductId!)!.transaction_type).toBeNull(); // nothing published without a photo
    }
    // Not tried again until the wait is over, so the loop does not hammer Whatnot.
    expect(await runPushStep(deps, { batchId })).toMatchObject({ processedNow: 0, queued: 2 });

    // The photos arrive; the wait ends; the same products are published, not recreated.
    fake.holdMedia = false;
    await prisma.wnItem.updateMany({ where: { batchId }, data: { pushRetryAt: new Date(Date.now() - 1000) } });
    expect(await runPushStep(deps, { batchId })).toMatchObject({ pushed: 2, queued: 0, failed: 0 });
    items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    expect(items.every((i) => i.pushStatus === "PUSHED" && i.pushRetryAt === null && i.pushWaitingSince === null)).toBe(true);
    expect(fake.products.size).toBe(2);
    expect(fake.callsTo("POST", /^\/products$/)).toHaveLength(2);
    expect([...fake.products.values()].every((p) => p.transaction_type === "auction")).toBe(true);
  });

  it("photos that never load: after 10 minutes the item fails with a plain message, and Retry starts the wait again", async () => {
    const { batchId, ids } = await finalizedBatch(1);
    await chooseCovers(ids, "original");
    await queueForPush({ batchId });
    fake.holdMedia = true;
    await runPushStep(deps, { batchId });
    await prisma.wnItem.update({ where: { id: ids[0] }, data: { pushWaitingSince: new Date(Date.now() - MEDIA_WAIT_MS - 60_000), pushRetryAt: new Date(Date.now() - 1000) } });
    const r = await runPushStep(deps, { batchId });
    expect(r).toMatchObject({ failed: 1, queued: 0 });
    const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(item.pushError).toMatch(/could not load this item's photos/);
    expect(item.pushStep).toBe("stocked");
    await retryItem(ids[0]);
    fake.holdMedia = false;
    expect(await runPushStep(deps, { batchId })).toMatchObject({ pushed: 1, failed: 0 });
    expect(fake.products.size).toBe(1);
  });

  it("setup check: a throwaway product proves Whatnot can load photos, and is always deleted", async () => {
    const ok = await checkWhatnotCanLoadPhotos(deps, "listing/_setup-check/test.jpg");
    expect(ok).toMatchObject({ ok: true, host: "images.whatnot.com" });
    expect(fake.products.size).toBe(0);
    expect(fake.calls.some((c) => c.path.startsWith("/merchandising"))).toBe(false); // never published, never in a show

    fake.holdMedia = true;
    const bad = await checkWhatnotCanLoadPhotos(deps, "listing/_setup-check/test.jpg");
    expect(bad.ok).toBe(false);
    expect((bad as { problem: string }).problem).toMatch(/B2_PUBLIC_URL/);
    expect(fake.products.size).toBe(0);
  });

  it("nightly backup: every table is dumped to one gzip file, and old backups are pruned", async () => {
    await finalizedBatch(1);
    const stored = new Map<string, Buffer>();
    stored.set("backups/olliepod-2026-11-01.ndjson.gz", Buffer.from("old"));
    stored.set("backups/notes.txt", Buffer.from("not a backup"));
    const now = new Date("2026-12-04T08:00:00Z");
    const r = await runBackup({
      now,
      put: async (k, b) => void stored.set(k, Buffer.from(b)),
      list: async () => [...stored.keys()],
      remove: async (keys) => keys.forEach((k) => stored.delete(k)),
    });
    expect(r).toMatchObject({ ok: true, key: "backups/olliepod-2026-12-04.ndjson.gz" });
    expect([...stored.keys()].sort()).toEqual(["backups/notes.txt", "backups/olliepod-2026-12-04.ndjson.gz"]);
    const lines = gunzipSync(stored.get("backups/olliepod-2026-12-04.ndjson.gz")!).toString().trim().split("\n").map((l) => JSON.parse(l));
    const tables = new Set(lines.map((l) => l.table));
    expect(tables.has("WnItem")).toBe(true);
    expect(tables.has("WnSetting")).toBe(true);
    expect(tables.has("_prisma_migrations")).toBe(true);
    const item = lines.find((l) => l.table === "WnItem")!;
    expect(item.row).toMatchObject({ status: "FINALIZED", seriesCode: 500 });
    const setting = await prisma.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } });
    expect(setting.lastBackupAt?.toISOString()).toBe(now.toISOString());
    expect(setting.lastBackupNote).toMatch(/^OK: \d+ tables/);

    const failing = await runBackup({ now, put: async () => { throw new Error("bucket unreachable"); } });
    expect(failing).toMatchObject({ ok: false, note: "FAILED: bucket unreachable" });
    expect((await prisma.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } })).lastBackupNote).toBe("FAILED: bucket unreachable");
  });

  it("mediaKeys: cover first, no duplicates, at most 10, hidden and separator photos left out", async () => {
    const { ids } = await finalizedBatch(1);
    await chooseCovers(ids, "original");
    const photos = await prisma.wnPhoto.findMany({ where: { itemId: ids[0] }, orderBy: { position: "asc" } });
    await prisma.wnPhoto.update({ where: { id: photos[3].id }, data: { hidden: true } });
    const item = await prisma.wnItem.findUniqueOrThrow({
      where: { id: ids[0] },
      include: { photos: { where: { deletedAt: null, hidden: false, kind: { not: "SEPARATOR" } }, orderBy: { position: "asc" } }, covers: true },
    });
    const keys = mediaKeys(item).map((m) => m.key);
    expect(keys).toHaveLength(3);
    expect(keys).not.toContain(photos[3].b2Key);
    expect(PUSH_STEPS).toEqual(["created", "variant", "stocked", "published"]);
  });
});
