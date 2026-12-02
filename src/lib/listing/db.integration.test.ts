// Integration tests against a real Postgres with every migration applied.
// Run with: TEST_DATABASE_URL=postgresql://...@127.0.0.1:5432/olliepod_test npm run test:db
// Skipped when TEST_DATABASE_URL is not set. They clear the Wn* tables, so they refuse to run
// against anything but a local database whose name contains "test".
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
vi.mock("@/lib/storage", () => ({ readListingPhoto: vi.fn(async () => Buffer.from("jpeg")) }));

import { prisma } from "@/lib/prisma";
import { createBatch, ensureListingSeeded, groupNewPhotos, mergeItems, registerPhoto, splitItem, BatchLockedError } from "./server";
import { approveItem, saveItem, unapproveItem, ItemLockedError } from "./review";
import { finalizeBatch, previewFinalize, unfinalizeBatch, FinalizeError, isVoidedBarcode } from "./finalize";
import { applyMeasurements, numberForBarcode, previewMeasurements } from "./measureServer";
import { readItem } from "./ai";
import { wipeInventory } from "./wipe";
import { changeSeries, changeType, changeVintageKind, type CardState } from "./itemDefaults";
import { ensureStandingBucketsSeeded } from "@/lib/buckets";
import { LabelError, batchLabelPages, lookupScan, singleLabelPage } from "@/lib/labels/server";

const TYPE_FOR_SERIES: Record<number, string> = { 0: "tops", 100: "dresses", 200: "tops", 300: "jackets", 400: "tops", 500: "dresses", 600: "jeans", 700: "bras", 800: "shoes", 900: "jewelry" };
const blank: CardState = { seriesCode: null, typeKey: null, isNwt: false, accessoryKind: null, vintageKind: null, subCategory: null, condition: null, price: null };

function completeFields(seriesCode: number) {
  let s = changeType(changeSeries(blank, seriesCode), TYPE_FOR_SERIES[seriesCode]);
  if (seriesCode === 200) s = changeVintageKind(s, "y2k");
  return { ...s, price: s.price ?? 20, brand: "Torrid", sizeRaw: "2", descPhrase: "Black Maxi Dress", noFlaws: true };
}

let clock = Date.parse("2026-12-01T10:00:00Z");
const nextTime = () => new Date((clock += 1000));

/** Registers photos for `n` items (separator card between items) and groups them. Returns item ids in stack order. */
async function batchWithItems(n: number, photosPerItem = 2): Promise<{ batchId: string; itemIds: string[] }> {
  const batch = await createBatch(`test ${n}`);
  for (let i = 0; i < n; i++) {
    for (let p = 0; p < photosPerItem; p++) {
      await registerPhoto({ batchId: batch.id, clientKey: `${batch.id}-i${i}-p${p}`, b2Key: `k/${i}/${p}`, capturedAt: nextTime(), fileName: `IMG_${i}_${p}.jpg`, isSeparator: false });
    }
    await registerPhoto({ batchId: batch.id, clientKey: `${batch.id}-sep${i}`, b2Key: `k/sep${i}`, capturedAt: nextTime(), fileName: `SEP_${i}.jpg`, isSeparator: true });
  }
  expect(await groupNewPhotos(batch.id)).toBe(n);
  const items = await prisma.wnItem.findMany({ where: { batchId: batch.id }, orderBy: { stackPosition: "asc" } });
  return { batchId: batch.id, itemIds: items.map((i) => i.id) };
}

async function approveAs(itemId: string, seriesCode: number) {
  await saveItem(itemId, completeFields(seriesCode));
  const r = await approveItem(itemId);
  if (!r.ok) throw new Error(`approve failed: ${r.problems.join(" ")}`);
}

const numbersOf = async (batchId: string) =>
  (await prisma.wnItem.findMany({ where: { batchId, status: { not: "DELETED" } }, orderBy: { stackPosition: "asc" } })).map((i) => i.displayNumber ?? "HOLD");

describe.skipIf(!TEST_URL)("listing system against a real database", { timeout: 120_000 }, () => {
  beforeEach(async () => {
    await prisma.wnPhoto.deleteMany();
    await prisma.wnItem.deleteMany();
    await prisma.wnBatch.deleteMany();
    await prisma.wnVoidedBarcode.deleteMany();
    await ensureListingSeeded();
    await prisma.wnSetting.update({ where: { id: "singleton" }, data: { nextBarcodeSeq: 1 } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // --- grouping ---------------------------------------------------------------

  it("orders photos by capture time whatever order they arrive in, and groups by separator card", async () => {
    const batch = await createBatch("order");
    const t = (s: number) => new Date(Date.parse("2026-12-01T09:00:00Z") + s * 1000);
    const photos = [
      { key: "a1", at: 1, sep: false },
      { key: "a2", at: 2, sep: false },
      { key: "s1", at: 3, sep: true },
      { key: "s1b", at: 4, sep: true }, // repeated card
      { key: "b1", at: 5, sep: false },
      { key: "s2", at: 6, sep: true },
      { key: "c1", at: 7, sep: false },
      { key: "c2", at: 8, sep: false },
    ];
    for (const p of [...photos].reverse()) {
      await registerPhoto({ batchId: batch.id, clientKey: p.key, b2Key: p.key, capturedAt: t(p.at), fileName: p.key, isSeparator: p.sep });
    }
    expect(await groupNewPhotos(batch.id)).toBe(3);
    const items = await prisma.wnItem.findMany({ where: { batchId: batch.id }, orderBy: { stackPosition: "asc" }, include: { photos: { orderBy: { position: "asc" } } } });
    expect(items.map((i) => i.photos.map((p) => p.clientKey))).toEqual([["a1", "a2"], ["b1"], ["c1", "c2"]]);
    expect(items.map((i) => i.photos[0].kind)).toEqual(["COVER", "COVER", "COVER"]);

    // A second chunk starts new items after the existing ones.
    await registerPhoto({ batchId: batch.id, clientKey: "d1", b2Key: "d1", capturedAt: t(20), fileName: "d1", isSeparator: false });
    expect(await groupNewPhotos(batch.id)).toBe(1);
    expect(await prisma.wnItem.count({ where: { batchId: batch.id } })).toBe(4);

    // Re-registering the same file (resume) does not duplicate it.
    await registerPhoto({ batchId: batch.id, clientKey: "d1", b2Key: "d1", capturedAt: t(20), fileName: "d1", isSeparator: false });
    expect(await prisma.wnPhoto.count({ where: { batchId: batch.id, clientKey: "d1" } })).toBe(1);
  });

  it("splits and merges items and keeps stack positions contiguous", async () => {
    const { batchId, itemIds } = await batchWithItems(3, 3);
    const first = await prisma.wnPhoto.findMany({ where: { itemId: itemIds[0] }, orderBy: { position: "asc" } });
    await splitItem(itemIds[0], first[1].id);
    let items = await prisma.wnItem.findMany({ where: { batchId, status: { not: "DELETED" } }, orderBy: { stackPosition: "asc" }, include: { photos: true } });
    expect(items.map((i) => [i.stackPosition, i.photos.length])).toEqual([[1, 1], [2, 2], [3, 3], [4, 3]]);
    await mergeItems(items[1].id, items[0].id);
    items = await prisma.wnItem.findMany({ where: { batchId, status: { not: "DELETED" } }, orderBy: { stackPosition: "asc" }, include: { photos: true } });
    expect(items.map((i) => [i.stackPosition, i.photos.length])).toEqual([[1, 3], [2, 3], [3, 3]]);
  });

  // --- finalize -----------------------------------------------------------------

  it("finalizes approved items in stack order with HOLD for the unapproved one (the Ollie's-turn scenario)", async () => {
    const { batchId, itemIds } = await batchWithItems(10);
    const series = [500, 500, 400, 500, 0, 600, 400, 500, 900, 200];
    for (const [i, id] of itemIds.entries()) if (i !== 3) await approveAs(id, series[i]);

    const preview = await previewFinalize(batchId);
    expect(preview.rows.map((r) => (r.hold ? "HOLD" : r.displayNumber))).toEqual(["501", "502", "401", "HOLD", "001", "601", "402", "503", "901", "201"]);

    expect(await finalizeBatch(batchId)).toEqual({ numbered: 9, held: 1 });
    expect(await numbersOf(batchId)).toEqual(["501", "502", "401", "HOLD", "001", "601", "402", "503", "901", "201"]);

    const items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    expect(items.map((i) => i.barcodeId)).toEqual(["OP000001", "OP000002", "OP000003", null, "OP000004", "OP000005", "OP000006", "OP000007", "OP000008", "OP000009"]);
    expect(items.map((i) => i.status)).toEqual(["FINALIZED", "FINALIZED", "FINALIZED", "DRAFT", ...Array(6).fill("FINALIZED")]);
    expect(items[0].title).toBe("501 | TORRID | 2 (2X) | Black Maxi Dress");
    expect(items[0].description).toBe("Size: 2 (2X)\nFlaws: No flaws noted");
    expect(items[3].title).toBeNull();
    expect((await prisma.wnBatch.findUniqueOrThrow({ where: { id: batchId } })).status).toBe("FINALIZED");
    expect((await prisma.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } })).nextBarcodeSeq).toBe(10);

    // Locked after finalize.
    await expect(saveItem(itemIds[0], { brand: "X" })).rejects.toThrow(ItemLockedError);
    await expect(unapproveItem(itemIds[0])).rejects.toThrow(ItemLockedError);
    await expect(groupNewPhotos(batchId)).rejects.toThrow(BatchLockedError);
    await expect(finalizeBatch(batchId)).rejects.toThrow("already finalized");
  });

  it("required spec test, end to end: 501-509 finalized, all sold but 502 and 507, next eight are 501 503 504 505 506 508 509 510", async () => {
    const first = await batchWithItems(9, 1);
    for (const id of first.itemIds) await approveAs(id, 500);
    await finalizeBatch(first.batchId);
    expect(await numbersOf(first.batchId)).toEqual(["501", "502", "503", "504", "505", "506", "507", "508", "509"]);
    await prisma.wnItem.updateMany({ where: { batchId: first.batchId, displayNumber: { notIn: ["502", "507"] } }, data: { status: "SOLD", soldAt: new Date() } });

    const second = await batchWithItems(8, 1);
    for (const id of second.itemIds) await approveAs(id, 500);
    await finalizeBatch(second.batchId);
    expect(await numbersOf(second.batchId)).toEqual(["501", "503", "504", "505", "506", "508", "509", "510"]);
    // Barcode IDs keep counting; sold items keep theirs.
    expect((await prisma.wnItem.findFirstOrThrow({ where: { batchId: second.batchId }, orderBy: { stackPosition: "asc" } })).barcodeId).toBe("OP000010");
  });

  it("refuses to finalize with nothing approved, or with an approved item that became incomplete", async () => {
    const { batchId, itemIds } = await batchWithItems(2, 1);
    await expect(finalizeBatch(batchId)).rejects.toThrow(FinalizeError);
    await approveAs(itemIds[0], 500);
    await prisma.wnItem.update({ where: { id: itemIds[0] }, data: { price: null } }); // simulate a bad record
    await expect(finalizeBatch(batchId)).rejects.toThrow("Item 1 is missing something");
    expect(await numbersOf(batchId)).toEqual(["HOLD", "HOLD"]);
  });

  // --- un-finalize ----------------------------------------------------------------

  it("un-finalize releases numbers, voids labels for good, and a re-finalize issues new barcode IDs", async () => {
    const { batchId, itemIds } = await batchWithItems(3, 1);
    for (const id of itemIds) await approveAs(id, 400);
    await finalizeBatch(batchId);
    expect(await unfinalizeBatch(batchId)).toEqual({ released: 3 });

    const items = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    expect(items.every((i) => i.status === "APPROVED" && i.numberValue === null && i.barcodeId === null && i.displayNumber === null && i.title === null)).toBe(true);
    expect((await prisma.wnBatch.findUniqueOrThrow({ where: { id: batchId } })).status).toBe("OPEN");
    expect(await isVoidedBarcode("OP000001")).toBe(true);
    expect(await prisma.wnVoidedBarcode.count()).toBe(3);

    // Items can be edited again after un-approving.
    await unapproveItem(itemIds[0]);
    await saveItem(itemIds[0], { descPhrase: "Red Top" });
    await approveItem(itemIds[0]);

    await finalizeBatch(batchId);
    const again = await prisma.wnItem.findMany({ where: { batchId }, orderBy: { stackPosition: "asc" } });
    expect(again.map((i) => i.displayNumber)).toEqual(["401", "402", "403"]);
    expect(again.map((i) => i.barcodeId)).toEqual(["OP000004", "OP000005", "OP000006"]);
    expect(again[0].title).toBe("401 | TORRID | 2 (2X) | Red Top");
  });

  it("un-finalize is refused once any item in the batch has been pushed", async () => {
    const { batchId, itemIds } = await batchWithItems(2, 1);
    for (const id of itemIds) await approveAs(id, 500);
    await finalizeBatch(batchId);
    await prisma.wnItem.update({ where: { id: itemIds[1] }, data: { status: "PUSHED", whatnotProductId: "123" } });
    await expect(unfinalizeBatch(batchId)).rejects.toThrow("already in Whatnot");
    expect(await numbersOf(batchId)).toEqual(["501", "502"]);
  });

  // --- safety ---------------------------------------------------------------------

  it("a 100-item batch groups correctly, finalizes and has no duplicate numbers", async () => {
    const { batchId, itemIds } = await batchWithItems(100, 3);
    expect(itemIds).toHaveLength(100);
    const codes = [0, 100, 200, 300, 400, 500, 600, 700, 800, 900];
    for (const [i, id] of itemIds.entries()) await approveAs(id, codes[i % 10]);
    expect(await finalizeBatch(batchId)).toEqual({ numbered: 100, held: 0 });

    const numbers = await numbersOf(batchId);
    expect(new Set(numbers).size).toBe(100);
    expect(numbers.slice(0, 10)).toEqual(["001", "101", "201", "301", "401", "501", "601", "701", "801", "901"]);
    expect(numbers.slice(90)).toEqual(["010", "110", "210", "310", "410", "510", "610", "710", "810", "910"]);
    const dupes = await prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM (SELECT 1 FROM "WnItem" WHERE "numberValue" IS NOT NULL AND status NOT IN ('SOLD','DELETED') GROUP BY "seriesCode","numberValue","numberSuffix" HAVING COUNT(*) > 1) d`;
    expect(Number(dupes[0].n)).toBe(0);
    const barcodes = (await prisma.wnItem.findMany({ where: { batchId }, select: { barcodeId: true } })).map((i) => i.barcodeId);
    expect(new Set(barcodes).size).toBe(100);
  });

  it("two batches finalized at the same moment never share a number or a barcode", async () => {
    const a = await batchWithItems(20, 1);
    const b = await batchWithItems(20, 1);
    for (const id of [...a.itemIds, ...b.itemIds]) await approveAs(id, 500);
    await Promise.all([finalizeBatch(a.batchId), finalizeBatch(b.batchId)]);
    const all = await prisma.wnItem.findMany({ where: { batchId: { in: [a.batchId, b.batchId] } } });
    expect(new Set(all.map((i) => i.displayNumber)).size).toBe(40);
    expect(new Set(all.map((i) => i.barcodeId)).size).toBe(40);
    expect(all.map((i) => i.numberValue!).sort((x, y) => x - y)).toEqual(Array.from({ length: 40 }, (_, i) => 501 + i));
  });

  it("the database itself refuses two live items with the same number, but allows reuse after a sale", async () => {
    const batch = await createBatch("raw");
    const make = (status: "LISTED" | "SOLD", pos: number) =>
      prisma.wnItem.create({ data: { batchId: batch.id, stackPosition: pos, seriesCode: 500, numberValue: 501, numberSuffix: "", displayNumber: "501", status } });
    const first = await make("LISTED", 1);
    await expect(make("LISTED", 2)).rejects.toMatchObject({ code: "P2002" });
    await prisma.wnItem.update({ where: { id: first.id }, data: { status: "SOLD" } });
    await expect(make("LISTED", 3)).resolves.toBeTruthy();
    // 501A is a different number from 501.
    await expect(prisma.wnItem.create({ data: { batchId: batch.id, stackPosition: 4, seriesCode: 500, numberValue: 501, numberSuffix: "A", displayNumber: "501A", status: "LISTED" } })).resolves.toBeTruthy();
  });

  it("uses letter suffixes once all 99 plain numbers are live, and a freed plain number first", async () => {
    const holder = await createBatch("full series");
    await prisma.wnItem.createMany({
      data: Array.from({ length: 99 }, (_, i) => ({ batchId: holder.id, stackPosition: i + 1, seriesCode: 500, numberValue: 501 + i, numberSuffix: "", displayNumber: String(501 + i), status: "LISTED" as const })),
    });
    const next = await batchWithItems(2, 1);
    for (const id of next.itemIds) await approveAs(id, 500);
    await finalizeBatch(next.batchId);
    expect(await numbersOf(next.batchId)).toEqual(["501A", "502A"]);

    await prisma.wnItem.updateMany({ where: { batchId: holder.id, numberValue: 550 }, data: { status: "SOLD" } });
    const third = await batchWithItems(2, 1);
    for (const id of third.itemIds) await approveAs(id, 500);
    await finalizeBatch(third.batchId);
    expect(await numbersOf(third.batchId)).toEqual(["550", "503A"]);
  });

  it("never reuses a barcode ID even if the stored sequence goes backwards", async () => {
    const a = await batchWithItems(2, 1);
    for (const id of a.itemIds) await approveAs(id, 400);
    await finalizeBatch(a.batchId); // OP000001-2
    await unfinalizeBatch(a.batchId); // voided
    await finalizeBatch(a.batchId); // OP000003-4
    await prisma.wnSetting.update({ where: { id: "singleton" }, data: { nextBarcodeSeq: 1 } }); // simulate a lost setting
    const b = await batchWithItems(1, 1);
    await approveAs(b.itemIds[0], 400);
    await finalizeBatch(b.batchId);
    expect((await prisma.wnItem.findUniqueOrThrow({ where: { id: b.itemIds[0] } })).barcodeId).toBe("OP000005");
  });

  // --- measurements, AI apply, wipe -------------------------------------------------

  it("measurements update the stored title (PTP after the size) and description", async () => {
    const { batchId, itemIds } = await batchWithItems(2, 1);
    for (const id of itemIds) await approveAs(id, 500);
    await finalizeBatch(batchId);
    expect(await applyMeasurements([{ itemId: itemIds[0], fields: { ptp: 24, length: 30 } }, { itemId: itemIds[0], fields: { waist: 20 } }])).toEqual({ updated: 1 });
    const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemIds[0] } });
    expect(item.title).toBe('501 | TORRID | 2 (2X) PTP 24" | Black Maxi Dress');
    expect(item.description).toContain("Measurements (inches): PTP 24, Waist 20, Length 30");
    expect(await numberForBarcode(item.barcodeId!)).toBe("501");
    expect(await numberForBarcode("OP999999")).toBeNull();
    // A draft (unnumbered) item is ignored.
    const draft = await batchWithItems(1, 1);
    expect(await applyMeasurements([{ itemId: draft.itemIds[0], fields: { ptp: 20 } }])).toEqual({ updated: 0 });
  });

  it("the measurements preview finds finalized items by number, and only those", async () => {
    const { batchId, itemIds } = await batchWithItems(2, 1);
    await approveAs(itemIds[0], 500);
    const entries = [{ item_number: "501", ptp: 24, waist: null, hips: null, length: null, ring_size: null, unparsed_text: null }];
    const fake = { messages: { parse: vi.fn().mockResolvedValue({ parsed_output: { entries }, stop_reason: "end_turn" }) } };

    // Approved but not finalized: no number yet, so nothing matches, and it says why.
    let rows = await previewMeasurements("501 pit to pit 24", fake);
    expect(rows[0].status).toBe("flagged");
    expect(rows[0].warnings).toEqual(["No item has a number yet. Numbers are given when you finalize a batch, so add measurements after finalizing.", "Heard: PTP 24."]);

    await finalizeBatch(batchId);
    rows = await previewMeasurements("501 pit to pit 24", fake);
    expect(rows[0]).toMatchObject({ status: "ok", number: "501", itemId: itemIds[0], fields: { ptp: 24 } });
    expect(rows[0].newTitle).toBe('501 | TORRID | 2 (2X) PTP 24" | Black Maxi Dress');

    // Once sold, the number no longer matches.
    await prisma.wnItem.update({ where: { id: itemIds[0] }, data: { status: "SOLD" } });
    rows = await previewMeasurements("501 pit to pit 24", fake);
    expect(rows[0].status).toBe("flagged");
  });

  it("an AI reading fills only empty fields, marks tag photos and puts the cover first", async () => {
    const { itemIds } = await batchWithItems(1, 3);
    await saveItem(itemIds[0], { brand: "Lane Bryant" }); // typed by Ollie before the read
    const reading = {
      item_type: "dresses",
      color: "Black",
      brand: "Torrid",
      size: "2",
      material: null,
      size_tag_photo: 3,
      material_tag_photo: null,
      cover_photo: 2,
      description_phrase: "Black Maxi Dress",
      confidence: { item_type: 0.9, color: 0.9, brand: 0.9, size: 0.9, material: null, description_phrase: 0.9 },
    };
    const parse = vi.fn().mockResolvedValue({ parsed_output: reading, stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });
    await readItem(itemIds[0], { messages: { parse } });
    const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemIds[0] }, include: { photos: { orderBy: { position: "asc" } } } });
    expect(item).toMatchObject({ aiStatus: "DONE", brand: "Lane Bryant", sizeRaw: "2", color: "Black", descPhrase: "Black Maxi Dress", material: null, typeKey: null });
    expect(item.photos.map((p) => [p.clientKey.split("-").pop(), p.kind])).toEqual([
      ["p1", "COVER"],
      ["p0", "DETAIL"],
      ["p2", "SIZE_TAG"],
    ]);
    expect((item.aiJson as { reading: { size: string } }).reading.size).toBe("2");
  });

  // --- labels (Phase 2) --------------------------------------------------------------

  it("labels: a batch prints in stack order with HOLD for unapproved and SOLD for sold items", async () => {
    const { batchId, itemIds } = await batchWithItems(4, 1);
    for (const [i, id] of itemIds.entries()) if (i !== 1) await approveAs(id, 500);
    await expect(batchLabelPages(batchId)).rejects.toThrow("Finalize the batch");
    await finalizeBatch(batchId);
    let r = await batchLabelPages(batchId);
    expect(r.pages).toEqual([
      { kind: "item", barcodeId: "OP000001", number: "501" },
      { kind: "hold", stackPosition: 2 },
      { kind: "item", barcodeId: "OP000002", number: "502" },
      { kind: "item", barcodeId: "OP000003", number: "503" },
    ]);
    expect(r.numbered).toBe(3);
    await prisma.wnItem.update({ where: { id: itemIds[2] }, data: { status: "SOLD" } });
    r = await batchLabelPages(batchId);
    expect(r.pages[2]).toEqual({ kind: "hold", stackPosition: 3, word: "SOLD" });
  });

  it("labels: reprint one by number or barcode ID; voided IDs are refused and point at the new label", async () => {
    const { batchId, itemIds } = await batchWithItems(2, 1);
    for (const id of itemIds) await approveAs(id, 400);
    await finalizeBatch(batchId); // 401 = OP000001, 402 = OP000002
    expect((await singleLabelPage("401")).page).toEqual({ kind: "item", barcodeId: "OP000001", number: "401" });
    expect((await singleLabelPage(" op000002 ")).page).toEqual({ kind: "item", barcodeId: "OP000002", number: "402" });
    expect((await singleLabelPage("#402")).page).toMatchObject({ number: "402" });

    await unfinalizeBatch(batchId);
    await finalizeBatch(batchId); // now OP000003, OP000004
    await expect(singleLabelPage("OP000001")).rejects.toThrow("OP000001 was voided when its batch was un-finalized, so it is never reprinted. Item 401 now has label OP000003: reprint that one.");
    expect((await singleLabelPage("401")).page).toEqual({ kind: "item", barcodeId: "OP000003", number: "401" });

    await prisma.wnItem.update({ where: { id: itemIds[1] }, data: { status: "SOLD" } });
    await expect(singleLabelPage("OP000004")).rejects.toThrow("which has sold");
    await expect(singleLabelPage("402")).rejects.toThrow("No unsold item is numbered 402");
    await expect(singleLabelPage("OP999999")).rejects.toThrow("No item has the barcode OP999999");
    await expect(singleLabelPage("hello")).rejects.toBeInstanceOf(LabelError);
    await expect(singleLabelPage("500")).rejects.toThrow("Type an item number"); // a divider, never an item
  });

  it("labels: the scan test drops the scanner's Enter, matches items, and explains every failure", async () => {
    const { batchId, itemIds } = await batchWithItems(1, 1);
    await approveAs(itemIds[0], 500);
    await finalizeBatch(batchId);

    const ok = await lookupScan("OP000001\r\n");
    expect(ok).toMatchObject({ pass: true, kind: "item", number: "501", read: "OP000001⏎⏎", status: "FINALIZED" });
    expect(await lookupScan("test3")).toMatchObject({ pass: true, kind: "calibration", sample: 3 });
    expect(await lookupScan("OP999999")).toMatchObject({ pass: false, reason: "No item has the barcode OP999999." });
    expect(await lookupScan("ОР000001")).toMatchObject({ pass: false }); // Cyrillic look-alikes from a wrong keyboard layout
    expect(await lookupScan("")).toMatchObject({ pass: false, reason: "Nothing was read." });

    await unfinalizeBatch(batchId);
    expect(await lookupScan("OP000001")).toMatchObject({ pass: false, reason: expect.stringContaining("was voided") });
  });

  it("the wipe clears legacy inventory only and leaves listing data alone", async () => {
    const { itemIds } = await batchWithItems(1, 1);
    await ensureStandingBucketsSeeded();
    await prisma.haul.create({ data: { channel: "THRIFT", haulDate: new Date(), totalCost: 10 } });
    const deleted = await wipeInventory();
    expect(deleted.haul).toBe(1);
    expect(deleted.categoryBucket).toBeGreaterThan(0);
    expect(await prisma.haul.count()).toBe(0);
    expect(await prisma.categoryBucket.count()).toBeGreaterThan(0); // recreated empty
    expect(await prisma.wnItem.count({ where: { id: itemIds[0] } })).toBe(1);
  });
});
