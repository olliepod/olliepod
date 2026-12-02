import "server-only";
import { prisma } from "@/lib/prisma";
import { parseBarcodeId } from "@/lib/listing/barcode";
import { formatItemNumber, parseItemNumber } from "@/lib/listing/numbering";
import { calibrationSampleNumber, type LabelPage } from "./layout";

/** A plain-language reason a label cannot be printed. */
export class LabelError extends Error {
  constructor(
    message: string,
    public readonly status: number = 409,
  ) {
    super(message);
    this.name = "LabelError";
  }
}

const GONE = ["SOLD", "DELETED"];

/**
 * Every label of a finalized batch, in stack order (spec Phase 2 section 2). Items without a number
 * (not approved at finalize) print HOLD in their place; items sold since print SOLD, so a reprint
 * still lines up with the physical stack. Voided barcode IDs are never on an item, so never printed.
 */
export async function batchLabelPages(batchId: string): Promise<{ pages: LabelPage[]; title: string; numbered: number }> {
  const batch = await prisma.wnBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw new LabelError("Batch not found.", 404);
  if (batch.status === "OPEN") throw new LabelError("Finalize the batch before printing its labels.");
  const items = await prisma.wnItem.findMany({
    where: { batchId, status: { not: "DELETED" } },
    orderBy: { stackPosition: "asc" },
    select: { stackPosition: true, status: true, displayNumber: true, barcodeId: true },
  });
  if (items.length === 0) throw new LabelError("This batch has no items.");
  let numbered = 0;
  const pages: LabelPage[] = items.map((i) => {
    if (i.status === "SOLD") return { kind: "hold", stackPosition: i.stackPosition, word: "SOLD" };
    if (!i.barcodeId || !i.displayNumber) return { kind: "hold", stackPosition: i.stackPosition };
    numbered++;
    return { kind: "item", barcodeId: i.barcodeId, number: i.displayNumber };
  });
  return { pages, title: `Labels: ${batch.name ?? batch.createdAt.toISOString().slice(0, 10)}`, numbered };
}

async function voidedMessage(barcodeId: string): Promise<string | null> {
  const voided = await prisma.wnVoidedBarcode.findUnique({ where: { barcodeId } });
  if (!voided) return null;
  const now = await prisma.wnItem.findUnique({ where: { id: voided.itemId }, select: { barcodeId: true, displayNumber: true, status: true } });
  const hint = now?.barcodeId && now.displayNumber && !GONE.includes(now.status) ? ` Item ${now.displayNumber} now has label ${now.barcodeId}: reprint that one.` : "";
  return `${barcodeId} was voided when its batch was un-finalized, so it is never reprinted.${hint}`;
}

/** "Reprint one" (spec Phase 2 section 2): one label, found by item number (501, 501A) or barcode ID. */
export async function singleLabelPage(query: string): Promise<{ page: LabelPage; title: string }> {
  const q = query.replace(/\s+/g, "").toUpperCase();
  if (!q) throw new LabelError("Type an item number like 501 or a barcode ID like OP000001.", 400);

  if (parseBarcodeId(q) != null) {
    const item = await prisma.wnItem.findUnique({ where: { barcodeId: q }, select: { barcodeId: true, displayNumber: true, status: true } });
    if (!item) throw new LabelError((await voidedMessage(q)) ?? `No item has the barcode ${q}.`, 404);
    if (item.status === "SOLD") throw new LabelError(`${q} belongs to item ${item.displayNumber ?? "?"}, which has sold. Its label is not reprinted.`);
    if (item.status === "DELETED" || !item.displayNumber) throw new LabelError(`${q} belongs to a deleted item.`);
    return { page: { kind: "item", barcodeId: q, number: item.displayNumber }, title: `Label ${item.displayNumber}` };
  }

  const n = parseItemNumber(q.replace(/^#/, ""));
  if (!n) throw new LabelError("Type an item number like 501 or a barcode ID like OP000001.", 400);
  const display = formatItemNumber(n);
  const item = await prisma.wnItem.findFirst({
    where: { displayNumber: display, status: { notIn: GONE as ("SOLD" | "DELETED")[] }, barcodeId: { not: null } },
    select: { barcodeId: true, displayNumber: true },
  });
  if (!item?.barcodeId) throw new LabelError(`No unsold item is numbered ${display}.`, 404);
  return { page: { kind: "item", barcodeId: item.barcodeId, number: display }, title: `Label ${display}` };
}

export type ScanResult =
  | { pass: true; read: string; kind: "item"; number: string; title: string | null; batch: string; status: string }
  | { pass: true; read: string; kind: "calibration"; sample: number }
  | { pass: false; read: string; reason: string };

/**
 * Scan test (spec Phase 2 section 5). A keyboard-mode scanner types the code and presses Enter; the
 * Enter and any stray spaces or line breaks are dropped. `read` shows exactly what arrived, with
 * hidden characters made visible, so a scanner set to the wrong keyboard layout is easy to spot.
 */
export async function lookupScan(raw: string): Promise<ScanResult> {
  const read = raw.replace(/\r/g, "⏎").replace(/\n/g, "⏎").replace(/\t/g, "⇥");
  const text = raw.replace(/[\r\n\t]/g, "").trim().toUpperCase();
  if (!text) return { pass: false, read, reason: "Nothing was read." };

  const sample = calibrationSampleNumber(text);
  if (sample) return { pass: true, read, kind: "calibration", sample };

  if (parseBarcodeId(text) == null) {
    return { pass: false, read, reason: "That is not an OlliePod barcode ID (OP and six digits). If letters look wrong, the scanner may be set to another keyboard layout." };
  }
  const item = await prisma.wnItem.findUnique({
    where: { barcodeId: text },
    select: { displayNumber: true, title: true, status: true, batch: { select: { name: true, createdAt: true } } },
  });
  if (!item) return { pass: false, read, reason: (await voidedMessage(text)) ?? `No item has the barcode ${text}.` };
  if (item.status === "SOLD") return { pass: false, read, reason: `Item ${item.displayNumber ?? "?"} has sold.` };
  if (item.status === "DELETED" || !item.displayNumber) return { pass: false, read, reason: "This label belongs to a deleted item." };
  return {
    pass: true,
    read,
    kind: "item",
    number: item.displayNumber,
    title: item.title,
    status: item.status,
    batch: item.batch.name ?? item.batch.createdAt.toISOString().slice(0, 10),
  };
}

/** Finalized batches, newest first, for the Labels screen. */
export async function printableBatches() {
  const batches = await prisma.wnBatch.findMany({ where: { status: { not: "OPEN" } }, orderBy: { finalizedAt: "desc" }, take: 30 });
  const counts = await prisma.wnItem.groupBy({ by: ["batchId"], where: { batchId: { in: batches.map((b) => b.id) }, status: { not: "DELETED" } }, _count: true });
  return batches.map((b) => ({ id: b.id, name: b.name ?? b.createdAt.toISOString().slice(0, 10), finalizedAt: b.finalizedAt, items: counts.find((c) => c.batchId === b.id)?._count ?? 0 }));
}
