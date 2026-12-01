import "server-only";
import { prisma } from "@/lib/prisma";
import { formatBarcodeId, parseBarcodeId } from "./barcode";
import { buildDescription } from "./description";
import { liveNumbersBySeries, planFinalize, RELEASED_STATUSES, type FinalizePlan } from "./numbering";
import { ensureListingSeeded } from "./server";
import { mapSize } from "./size";
import { buildTitle } from "./title";
import { approvalProblems } from "./validate";

/**
 * One lock for all numbering, shared by every batch: two finalizes running at once (two tabs,
 * a double click) are serialised, so they can never pick the same number. The partial unique
 * index in the migration is the second line of defence.
 */
const NUMBERING_LOCK = 7_340_001;

/** Long enough for a 100-item batch over a remote database connection. */
const TX = { maxWait: 15_000, timeout: 60_000 };

/** Statuses that mean an item has reached Whatnot, after which numbers can't be released. */
const PUSHED_OR_LATER = ["PUSHED", "LISTED", "UNSOLD", "SOLD", "RETURNED"] as const;

export class FinalizeError extends Error {}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type ItemRow = Awaited<ReturnType<Tx["wnItem"]["findMany"]>>[number];

const num = (d: { toString(): string } | null) => (d == null ? null : Number(d.toString()));

/**
 * The barcode sequence to use: never lower than the stored setting, and never lower than any ID
 * ever issued (live or voided). So even if the settings row were lost, no ID is ever reused.
 */
async function safeBarcodeSeq(tx: Tx, stored: number): Promise<number> {
  const [lastLive, lastVoided] = await Promise.all([
    tx.wnItem.findFirst({ where: { barcodeId: { not: null } }, orderBy: { barcodeId: "desc" }, select: { barcodeId: true } }),
    tx.wnVoidedBarcode.findFirst({ orderBy: { barcodeId: "desc" }, select: { barcodeId: true } }),
  ]);
  const highest = Math.max(0, ...[lastLive?.barcodeId, lastVoided?.barcodeId].map((b) => (b ? (parseBarcodeId(b) ?? 0) : 0)));
  return Math.max(stored, highest + 1);
}

async function loadForPlan(tx: Tx, batchId: string) {
  const items = await tx.wnItem.findMany({
    where: { batchId, status: { not: "DELETED" } },
    orderBy: { stackPosition: "asc" },
  });
  const seriesCodes = [...new Set(items.filter((i) => i.status === "APPROVED" && i.seriesCode != null).map((i) => i.seriesCode!))];
  const live = await tx.wnItem.findMany({
    where: { seriesCode: { in: seriesCodes }, numberValue: { not: null }, status: { notIn: [...RELEASED_STATUSES] } },
    select: { seriesCode: true, numberValue: true, numberSuffix: true, status: true },
  });
  return { items, liveBySeries: liveNumbersBySeries(live) };
}

function titleAndDescription(item: ItemRow, displayNumber: string, settings: { brandUppercase: boolean; titleMaxLength: number }) {
  const sizeDisplay = item.sizeRaw ? mapSize({ raw: item.sizeRaw, brand: item.brand, typeKey: item.typeKey }).display : null;
  const title = buildTitle({
    number: displayNumber,
    isNwt: item.isNwt,
    brand: item.brand,
    size: sizeDisplay,
    ptp: num(item.ptp),
    descPhrase: item.descPhrase,
    brandUppercase: settings.brandUppercase,
    maxLength: settings.titleMaxLength,
  }).title;
  const description = buildDescription({
    isNwt: item.isNwt,
    size: sizeDisplay,
    material: item.material,
    typeKey: item.typeKey,
    ptp: num(item.ptp),
    waist: num(item.waist),
    hips: num(item.hips),
    length: num(item.length),
    ringSize: item.ringSize,
    flaws: item.flaws,
    noFlaws: item.noFlaws,
  });
  return { sizeDisplay, title, description };
}

/**
 * What finalize would assign right now, without saving anything. Numbers can still change if
 * another batch is finalized first; the real finalize recomputes under the lock.
 */
export async function previewFinalize(batchId: string): Promise<FinalizePlan> {
  await ensureListingSeeded();
  return prisma.$transaction(async (tx) => {
    const settings = await tx.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } });
    const { items, liveBySeries } = await loadForPlan(tx, batchId);
    return planFinalize(items, liveBySeries, await safeBarcodeSeq(tx, settings.nextBarcodeSeq));
  });
}

/**
 * Finalize (spec Phase 1 section 6): approved items get numbers in stack order and barcode IDs;
 * everything else stays as it is and shows HOLD. Writes the final title and description.
 */
export async function finalizeBatch(batchId: string): Promise<{ numbered: number; held: number }> {
  await ensureListingSeeded();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${NUMBERING_LOCK}::bigint)`;

    const batch = await tx.wnBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new FinalizeError("Batch not found.");
    if (batch.status !== "OPEN") throw new FinalizeError("This batch is already finalized.");

    const settings = await tx.wnSetting.findUniqueOrThrow({ where: { id: "singleton" } });
    const { items, liveBySeries } = await loadForPlan(tx, batchId);
    const approved = items.filter((i) => i.status === "APPROVED");
    if (approved.length === 0) throw new FinalizeError("Approve at least one item before finalizing.");

    // Re-check every approved item: a finalized listing must be complete.
    const photoCounts = await tx.wnPhoto.groupBy({
      by: ["itemId"],
      where: { itemId: { in: approved.map((i) => i.id) }, deletedAt: null, kind: { not: "SEPARATOR" } },
      _count: true,
    });
    const incomplete = approved.filter(
      (i) =>
        approvalProblems({
          seriesCode: i.seriesCode,
          typeKey: i.typeKey,
          sizeRaw: i.sizeRaw,
          descPhrase: i.descPhrase,
          flaws: i.flaws,
          noFlaws: i.noFlaws,
          price: i.price,
          condition: i.condition,
          subCategory: i.subCategory,
          accessoryKind: i.accessoryKind,
          photoCount: photoCounts.find((c) => c.itemId === i.id)?._count ?? 0,
        }).length > 0,
    );
    if (incomplete.length) {
      throw new FinalizeError(`Item${incomplete.length === 1 ? "" : "s"} ${incomplete.map((i) => i.stackPosition).join(", ")} ${incomplete.length === 1 ? "is" : "are"} missing something. Un-approve and fix ${incomplete.length === 1 ? "it" : "them"} first.`);
    }

    const plan = planFinalize(items, liveBySeries, await safeBarcodeSeq(tx, settings.nextBarcodeSeq));
    let numbered = 0;
    for (const row of plan.rows) {
      if (row.hold) continue;
      const item = items.find((i) => i.id === row.id)!;
      const text = titleAndDescription(item, row.displayNumber, settings);
      // Conditional on APPROVED, so a concurrent un-approve can't leave a numbered draft.
      const res = await tx.wnItem.updateMany({
        where: { id: row.id, status: "APPROVED" },
        data: {
          status: "FINALIZED",
          numberValue: row.number.value,
          numberSuffix: row.number.suffix,
          displayNumber: row.displayNumber,
          barcodeId: row.barcodeId,
          ...text,
        },
      });
      if (res.count !== 1) throw new FinalizeError(`Item ${row.stackPosition} changed while finalizing. Try again.`);
      numbered++;
    }
    await tx.wnSetting.update({ where: { id: "singleton" }, data: { nextBarcodeSeq: plan.nextBarcodeSeq } });
    await tx.wnBatch.update({ where: { id: batchId }, data: { status: "FINALIZED", finalizedAt: new Date() } });
    return { numbered, held: plan.rows.length - numbered };
  }, TX);
}

/**
 * Un-finalize: allowed until any item in the batch has been pushed. Releases the numbers, voids
 * the barcode IDs (kept in WnVoidedBarcode, never reissued) and puts items back to approved.
 */
export async function unfinalizeBatch(batchId: string): Promise<{ released: number }> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${NUMBERING_LOCK}::bigint)`;

    const batch = await tx.wnBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new FinalizeError("Batch not found.");
    if (batch.status === "OPEN") throw new FinalizeError("This batch is not finalized.");

    const pushed = await tx.wnItem.count({
      where: { batchId, OR: [{ status: { in: [...PUSHED_OR_LATER] } }, { whatnotProductId: { not: null } }] },
    });
    if (batch.status === "PUSHED" || pushed > 0) throw new FinalizeError("Some items in this batch are already in Whatnot, so the batch can't be un-finalized.");

    const finalized = await tx.wnItem.findMany({ where: { batchId, status: "FINALIZED" } });
    for (const item of finalized) {
      if (item.barcodeId) {
        await tx.wnVoidedBarcode.upsert({ where: { barcodeId: item.barcodeId }, update: {}, create: { barcodeId: item.barcodeId, itemId: item.id } });
      }
      await tx.wnItem.update({
        where: { id: item.id },
        data: { status: "APPROVED", numberValue: null, numberSuffix: "", displayNumber: null, barcodeId: null, title: null },
      });
    }
    await tx.wnBatch.update({ where: { id: batchId }, data: { status: "OPEN", finalizedAt: null } });
    return { released: finalized.length };
  }, TX);
}

export interface FinalizeViewRow {
  id: string;
  stackPosition: number;
  status: string;
  displayNumber: string | null;
  barcodeId: string | null;
  title: string | null;
}

/** The stack-order list for the finalize screen. */
export async function getFinalizeView(batchId: string) {
  const batch = await prisma.wnBatch.findUnique({ where: { id: batchId } });
  if (!batch) return null;
  const items = await prisma.wnItem.findMany({
    where: { batchId, status: { not: "DELETED" } },
    orderBy: { stackPosition: "asc" },
    select: { id: true, stackPosition: true, status: true, displayNumber: true, barcodeId: true, title: true },
  });
  const pushed = items.some((i) => (PUSHED_OR_LATER as readonly string[]).includes(i.status));
  return { batch, items: items as FinalizeViewRow[], canUnfinalize: batch.status === "FINALIZED" && !pushed };
}

/** True if this barcode ID was voided by an un-finalize (Phase 2 refuses to reprint it). */
export async function isVoidedBarcode(barcodeId: string): Promise<boolean> {
  return (await prisma.wnVoidedBarcode.count({ where: { barcodeId } })) > 0;
}

export { formatBarcodeId };
