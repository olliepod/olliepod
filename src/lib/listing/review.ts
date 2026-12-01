import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ITEM_TYPES, SERIES } from "./catalog";
import { mapSize } from "./size";
import { approvalProblems } from "./validate";
import { getSettings } from "./server";

const text = z.string().max(500).nullable();

export const ItemPatchSchema = z
  .object({
    seriesCode: z.number().int().refine((n) => SERIES.some((s) => s.code === n)).nullable(),
    typeKey: z.string().refine((k) => ITEM_TYPES.some((t) => t.key === k)).nullable(),
    isNwt: z.boolean(),
    accessoryKind: z.enum(["jewelry", "accessory"]).nullable(),
    vintageKind: z.enum(["true_vintage", "y2k"]).nullable(),
    subCategory: text,
    condition: text,
    price: z.number().int().min(0).max(100000).nullable(),
    brand: text,
    sizeRaw: text,
    material: text,
    color: text,
    descPhrase: text,
    flaws: text,
    noFlaws: z.boolean(),
  })
  .partial()
  .strict();

export type ItemPatch = z.infer<typeof ItemPatchSchema>;

const blankToNull = (v: string | null | undefined) => {
  if (v == null) return v;
  const t = v.replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};

export class ItemLockedError extends Error {}

export async function saveItem(itemId: string, rawPatch: unknown) {
  const patch = ItemPatchSchema.parse(rawPatch);
  const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemId } });
  if (item.status !== "DRAFT") throw new ItemLockedError("Un-approve this item before changing it.");

  const data: Record<string, unknown> = { ...patch };
  for (const k of ["brand", "sizeRaw", "material", "color", "descPhrase", "flaws", "subCategory", "condition"] as const) {
    if (k in patch) data[k] = blankToNull(patch[k]);
  }
  // Typing flaws means "not no-flaws"; tapping No flaws keeps whatever was typed out of the description.
  if (patch.flaws && patch.noFlaws === undefined) data.noFlaws = false;

  const merged = { ...item, ...data } as typeof item;
  data.sizeDisplay = merged.sizeRaw ? mapSize({ raw: merged.sizeRaw, brand: merged.brand, typeKey: merged.typeKey }).display : null;
  // Conditional on DRAFT so a save from a stale tab can't change an approved or finalized item.
  const res = await prisma.wnItem.updateMany({ where: { id: itemId, status: "DRAFT" }, data });
  if (res.count !== 1) throw new ItemLockedError("Un-approve this item before changing it.");
}

async function problemsFor(itemId: string) {
  const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemId } });
  const photoCount = await prisma.wnPhoto.count({ where: { itemId, deletedAt: null, kind: { not: "SEPARATOR" } } });
  return {
    item,
    problems: approvalProblems({
      seriesCode: item.seriesCode,
      typeKey: item.typeKey,
      sizeRaw: item.sizeRaw,
      descPhrase: item.descPhrase,
      flaws: item.flaws,
      noFlaws: item.noFlaws,
      price: item.price,
      condition: item.condition,
      subCategory: item.subCategory,
      accessoryKind: item.accessoryKind,
      photoCount,
    }),
  };
}

export async function approveItem(itemId: string): Promise<{ ok: true } | { ok: false; problems: string[] }> {
  const { item, problems } = await problemsFor(itemId);
  if (item.status === "APPROVED") return { ok: true };
  if (item.status !== "DRAFT") return { ok: false, problems: ["This item is already finalized."] };
  if (problems.length) return { ok: false, problems };
  const res = await prisma.wnItem.updateMany({ where: { id: itemId, status: "DRAFT" }, data: { status: "APPROVED" } });
  if (res.count !== 1) return { ok: false, problems: ["This item changed while approving. Reload the page."] };
  return { ok: true };
}

export async function unapproveItem(itemId: string) {
  // Only ever APPROVED -> DRAFT, atomically: a finalized item (which has a number) is never touched.
  const res = await prisma.wnItem.updateMany({ where: { id: itemId, status: "APPROVED" }, data: { status: "DRAFT" } });
  if (res.count === 1) return;
  const item = await prisma.wnItem.findUniqueOrThrow({ where: { id: itemId } });
  if (item.status !== "DRAFT") throw new ItemLockedError("Un-finalize the batch before changing this item.");
}

/** Approves every draft that has no problems. Returns how many were approved and how many are still incomplete. */
export async function approveAllComplete(batchId: string) {
  const drafts = await prisma.wnItem.findMany({ where: { batchId, status: "DRAFT" }, select: { id: true } });
  let approved = 0;
  for (const d of drafts) if ((await approveItem(d.id)).ok) approved++;
  return { approved, incomplete: drafts.length - approved };
}

export async function getReviewSettings() {
  const s = await getSettings();
  return { titleMaxLength: s.titleMaxLength, brandUppercase: s.brandUppercase };
}
