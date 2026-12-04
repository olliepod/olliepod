import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { WhatnotApiError } from "@/lib/whatnot/client";
import type { WhatnotApi } from "@/lib/whatnot/api";
import { describePushError, PushUserError, type PushDeps } from "./push";

// Shows, evergreen items, end-of-show re-add and price edits (spec Phase 3 sections 2-5).

export class ShowError extends PushUserError {}

/** An item the app can add to a show: it exists on Whatnot and has not sold. */
const IN_SHOW_STATUSES = ["PUSHED", "LISTED", "UNSOLD", "RETURNED"] as const;

// ---------------------------------------------------------------------------
// Shows
// ---------------------------------------------------------------------------

/** Statuses after which a show's unsold items go back to "unsold". */
const FINISHED = ["ended", "stopped", "cancelled"];

/**
 * Reads the shows from Whatnot (upcoming, live and recently finished) into the app's copy. When a show has finished,
 * its items that did not sell and are in no other upcoming show become UNSOLD (spec "Status flow").
 */
export async function refreshShows(api: WhatnotApi) {
  const seen = new Map<string, Awaited<ReturnType<WhatnotApi["listShows"]>>[number]>();
  for (const status of ["scheduled", "live", "stopped", "ended"] as const) {
    for (const s of await api.listShows(status, status === "ended" || status === "stopped" ? 20 : 100)) seen.set(s.id, s);
  }
  for (const s of seen.values()) {
    const data = {
      title: s.title,
      status: s.status,
      visibility: s.visibility ?? null,
      scheduledStartAt: s.scheduled_start_at ? new Date(s.scheduled_start_at) : null,
      endedAt: s.ended_at ? new Date(s.ended_at) : null,
      syncedAt: new Date(),
    };
    await prisma.wnShow.upsert({ where: { whatnotShowId: s.id }, update: data, create: { whatnotShowId: s.id, ...data } });
  }
  const finished = await prisma.wnShow.findMany({ where: { status: { in: FINISHED } }, select: { id: true } });
  if (finished.length) {
    const stillUpcoming = await prisma.wnShowItem.findMany({ where: { show: { status: { notIn: FINISHED } }, itemId: { not: null } }, select: { itemId: true } });
    await prisma.wnItem.updateMany({
      where: {
        status: "LISTED",
        showItems: { some: { showId: { in: finished.map((f) => f.id) } } },
        id: { notIn: stillUpcoming.map((s) => s.itemId!) },
      },
      data: { status: "UNSOLD" },
    });
  }
  return listShows();
}

export function listShows() {
  return prisma.wnShow.findMany({ orderBy: [{ scheduledStartAt: "desc" }, { title: "asc" }], include: { _count: { select: { items: true } } } });
}

export interface ShowFilters {
  seriesCode?: number | null;
  typeKey?: string | null;
  /** Matches the printed size, e.g. "2X" or "18". */
  size?: string | null;
  /** Only items on Whatnot at least this many days. */
  olderThanDays?: number | null;
  /** Only items on Whatnot at most this many days. */
  newerThanDays?: number | null;
  /** Include items that are already in this show (shown flagged). */
  includeInShow?: boolean;
}

const DAY = 24 * 60 * 60 * 1000;

/** Items that can be added to a show, with a flag for the ones already in it. */
export async function showCandidates(showId: string, f: ShowFilters = {}) {
  const where: Prisma.WnItemWhereInput = {
    status: { in: [...IN_SHOW_STATUSES] },
    pushStatus: "PUSHED",
    whatnotProductId: { not: null },
    ...(f.seriesCode != null ? { seriesCode: f.seriesCode } : {}),
    ...(f.typeKey ? { typeKey: f.typeKey } : {}),
    ...(f.size?.trim() ? { sizeDisplay: { contains: f.size.trim(), mode: "insensitive" } } : {}),
    ...(f.olderThanDays != null || f.newerThanDays != null
      ? { pushedAt: { ...(f.olderThanDays != null ? { lte: new Date(Date.now() - f.olderThanDays * DAY) } : {}), ...(f.newerThanDays != null ? { gte: new Date(Date.now() - f.newerThanDays * DAY) } : {}) } }
      : {}),
  };
  const items = await prisma.wnItem.findMany({
    where,
    orderBy: [{ seriesCode: "asc" }, { numberValue: "asc" }, { numberSuffix: "asc" }],
    take: 600,
    include: { showItems: { where: { showId }, select: { id: true } } },
  });
  return items.map((i) => ({
    id: i.id,
    number: i.displayNumber!,
    title: i.title ?? "",
    seriesCode: i.seriesCode,
    typeKey: i.typeKey,
    size: i.sizeDisplay,
    price: i.price,
    daysListed: i.pushedAt ? Math.floor((Date.now() - i.pushedAt.getTime()) / DAY) : null,
    inShow: i.showItems.length > 0,
    syncPending: i.whatnotSyncPending,
  }));
}

export async function showSummary(showId: string) {
  const show = await prisma.wnShow.findUniqueOrThrow({ where: { id: showId }, include: { _count: { select: { items: true } } } });
  const evergreen = await prisma.wnShowItem.count({ where: { showId, evergreenId: { not: null } } });
  return { show, itemCount: show._count.items - evergreen, evergreenCount: evergreen };
}

export interface AddResult {
  itemId: string;
  number: string | null;
  outcome: "added" | "already" | "skipped" | "failed";
  message?: string;
}

/**
 * Adds items to a show with `POST /merchandising/products/{id}` (ADD). An item already in the show is reported and left
 * alone (a double ADD is harmless on Whatnot, but the lineup count must stay right). One item failing never stops the rest.
 */
export async function addItemsToShow(showId: string, itemIds: string[], deps: PushDeps): Promise<AddResult[]> {
  const show = await prisma.wnShow.findUniqueOrThrow({ where: { id: showId } });
  if (FINISHED.includes(show.status)) throw new ShowError("That show has already finished. Pick an upcoming show.");
  const items = await prisma.wnItem.findMany({ where: { id: { in: itemIds } }, include: { showItems: { where: { showId }, select: { id: true } } } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: AddResult[] = [];
  for (const id of itemIds) {
    const item = byId.get(id);
    if (!item) {
      out.push({ itemId: id, number: null, outcome: "failed", message: "Item not found." });
      continue;
    }
    const number = item.displayNumber;
    if (!item.whatnotProductId || item.pushStatus !== "PUSHED" || !(IN_SHOW_STATUSES as readonly string[]).includes(item.status)) {
      out.push({ itemId: id, number, outcome: "skipped", message: "Not on Whatnot yet, or already sold." });
      continue;
    }
    if (item.showItems.length > 0) {
      out.push({ itemId: id, number, outcome: "already", message: "Already in this show." });
      continue;
    }
    try {
      await deps.api.addToShow(item.whatnotProductId, show.whatnotShowId);
      await prisma.wnShowItem.create({ data: { showId, itemId: id } });
      if (item.status !== "LISTED") await prisma.wnItem.update({ where: { id }, data: { status: "LISTED" } });
      out.push({ itemId: id, number, outcome: "added" });
    } catch (e) {
      out.push({ itemId: id, number, outcome: "failed", message: describePushError(e) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Evergreen items: the x00 dividers and the 000A random pull
// ---------------------------------------------------------------------------

export const EVERGREEN_SLOTS = [
  { slot: "000", label: "000 divider (Ollie's Picks)", kind: "DIVIDER" },
  { slot: "100", label: "100 divider (New With Tags)", kind: "DIVIDER" },
  { slot: "200", label: "200 divider (Vintage)", kind: "DIVIDER" },
  { slot: "300", label: "300 divider (Outerwear & Layers)", kind: "DIVIDER" },
  { slot: "400", label: "400 divider (Tops & Knitwear)", kind: "DIVIDER" },
  { slot: "500", label: "500 divider (Dresses, Rompers & Jumpsuits)", kind: "DIVIDER" },
  { slot: "600", label: "600 divider (Jeans & Bottoms)", kind: "DIVIDER" },
  { slot: "700", label: "700 divider (Bras, Intimates & Swimwear)", kind: "DIVIDER" },
  { slot: "800", label: "800 divider (Shoes)", kind: "DIVIDER" },
  { slot: "900", label: "900 divider (Accessories & Jewelry)", kind: "DIVIDER" },
  { slot: "000A", label: "000A random pull", kind: "RANDOM_PULL" },
] as const;

export type EvergreenSlot = (typeof EVERGREEN_SLOTS)[number]["slot"];

/** The random-pull listing is topped up to this many. */
export const RANDOM_PULL_QUANTITY = 1000;

export async function listEvergreen() {
  const linked = await prisma.wnEvergreen.findMany();
  return EVERGREEN_SLOTS.map((s) => ({ ...s, linked: linked.find((l) => l.slot === s.slot) ?? null }));
}

/**
 * Looks through Whatnot for products Ollie made by hand for these slots: titles that start with a slot number such
 * as "300" or "000A", plus anything containing `search`. Items the app created (they carry a barcode ID) are never offered.
 */
export async function findEvergreenCandidates(api: WhatnotApi, search = "") {
  const needle = search.trim().toLowerCase();
  const out: { id: string; title: string; slot: string | null }[] = [];
  await api.scanProducts((p) => {
    if (p.external_id && /^OP\d{6}$/.test(p.external_id)) return;
    const t = p.title.trim();
    const m = t.match(/^(000A|[0-9]00)\b/i);
    if (m || (needle && t.toLowerCase().includes(needle))) out.push({ id: p.id, title: t, slot: m ? m[1].toUpperCase() : null });
    if (out.length >= 150) return false;
  });
  return out;
}

/** Links one slot to a Whatnot product, once. It is never numbered and gets no barcode ID or cost. */
export async function linkEvergreen(api: WhatnotApi, slot: string, productId: string) {
  const def = EVERGREEN_SLOTS.find((s) => s.slot === slot);
  if (!def) throw new ShowError("Unknown slot.");
  const id = productId.trim();
  if (!/^\d{1,19}$/.test(id)) throw new ShowError("A Whatnot product id is a number.");
  const product = await api.getProductOrNull(id);
  if (!product) throw new ShowError("Whatnot has no product with that id.");
  if (product.external_id && /^OP\d{6}$/.test(product.external_id)) throw new ShowError("That product is one of your numbered items, not a divider.");
  const taken = await prisma.wnEvergreen.findFirst({ where: { whatnotProductId: id, slot: { not: slot } } });
  if (taken) throw new ShowError(`That product is already linked as ${taken.slot}.`);
  const variants = await api.listVariants(id);
  if (variants.length !== 1) throw new ShowError(`Expected one variant on that product, found ${variants.length}.`);
  const data = { kind: def.kind, whatnotProductId: id, whatnotVariantId: variants[0].id, title: product.title, linkedAt: new Date() };
  return prisma.wnEvergreen.upsert({ where: { slot }, update: data, create: { slot, ...data } });
}

export async function unlinkEvergreen(slot: string) {
  await prisma.wnEvergreen.deleteMany({ where: { slot } });
}

/** "Re-up to 1000": sets the random pull's stock back to 1000. */
export async function reupRandomPull(api: WhatnotApi) {
  const pull = await prisma.wnEvergreen.findUnique({ where: { slot: "000A" } });
  if (!pull?.whatnotVariantId) throw new ShowError("Link the 000A random pull first.");
  await api.setQuantity(pull.whatnotVariantId, RANDOM_PULL_QUANTITY, `reup-000A-${randomUUID()}`);
  return RANDOM_PULL_QUANTITY;
}

/** One button: adds every linked divider and the random pull to a show. Ones already in it are left alone. */
export async function addEvergreenToShow(showId: string, deps: PushDeps) {
  const show = await prisma.wnShow.findUniqueOrThrow({ where: { id: showId } });
  if (FINISHED.includes(show.status)) throw new ShowError("That show has already finished. Pick an upcoming show.");
  const all = await prisma.wnEvergreen.findMany({ orderBy: { slot: "asc" }, include: { showItems: { where: { showId }, select: { id: true } } } });
  if (all.length === 0) throw new ShowError("No dividers are linked yet.");
  const out: { slot: string; outcome: "added" | "already" | "failed"; message?: string }[] = [];
  for (const e of all) {
    if (e.showItems.length) {
      out.push({ slot: e.slot, outcome: "already" });
      continue;
    }
    try {
      await deps.api.addToShow(e.whatnotProductId, show.whatnotShowId);
      await prisma.wnShowItem.create({ data: { showId, evergreenId: e.id } });
      out.push({ slot: e.slot, outcome: "added" });
    } catch (err) {
      out.push({ slot: e.slot, outcome: "failed", message: err instanceof WhatnotApiError && err.response.status === 404 ? "Whatnot no longer has this product. Link it again." : describePushError(err) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// End of show: re-add unsold items to the next show
// ---------------------------------------------------------------------------

/** Items that were in a show and have not sold. Sold items are never offered. */
export async function unsoldForShow(showId: string) {
  const rows = await prisma.wnShowItem.findMany({
    where: { showId, itemId: { not: null }, item: { status: { in: ["LISTED", "UNSOLD", "RETURNED", "PUSHED"] } } },
    include: { item: true },
  });
  return rows
    .map((r) => r.item!)
    .sort((a, b) => (a.seriesCode ?? 0) - (b.seriesCode ?? 0) || (a.numberValue ?? 0) - (b.numberValue ?? 0) || a.numberSuffix.localeCompare(b.numberSuffix))
    .map((i) => ({ id: i.id, number: i.displayNumber!, title: i.title ?? "", price: i.price, status: i.status }));
}

export interface ReaddResult {
  itemId: string;
  number: string | null;
  outcome: "added" | "already" | "no-stock" | "restocked" | "failed";
  message?: string;
}

/**
 * Re-adds unsold items to the next show. First it asks Whatnot how many are in stock: an item with none (it sold, or
 * Whatnot zeroed it after the show) is held back and reported, because re-adding a sold item would sell it twice.
 * Ollie can name items in `restockZero` to set their stock to 1 and add them anyway. Sales sync (Phase 5) will make
 * "sold" certain; until then this check is the safeguard.
 */
export async function readdToShow(toShowId: string, itemIds: string[], deps: PushDeps, restockZero: string[] = []): Promise<ReaddResult[]> {
  const show = await prisma.wnShow.findUniqueOrThrow({ where: { id: toShowId } });
  if (FINISHED.includes(show.status)) throw new ShowError("That show has already finished. Pick an upcoming show.");
  const items = await prisma.wnItem.findMany({ where: { id: { in: itemIds } }, include: { showItems: { where: { showId: toShowId }, select: { id: true } } } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: ReaddResult[] = [];
  for (const id of itemIds) {
    const item = byId.get(id);
    const number = item?.displayNumber ?? null;
    try {
      if (!item || !item.whatnotProductId || item.pushStatus !== "PUSHED" || !(["LISTED", "UNSOLD", "RETURNED", "PUSHED"] as string[]).includes(item.status)) {
        out.push({ itemId: id, number, outcome: "failed", message: "Not on Whatnot, or already sold." });
        continue;
      }
      if (item.showItems.length) {
        out.push({ itemId: id, number, outcome: "already", message: "Already in the next show." });
        continue;
      }
      const variants = await deps.api.listVariants(item.whatnotProductId);
      const variant = variants[0];
      const stock = variant?.inventory?.available_quantity ?? 0;
      let restocked = false;
      if (stock < 1) {
        if (!restockZero.includes(id)) {
          out.push({ itemId: id, number, outcome: "no-stock", message: "Whatnot shows 0 in stock. It may have sold, so it was not added." });
          continue;
        }
        await deps.api.setQuantity(variant.id, 1, `readd-${item.barcodeId}-${randomUUID()}`);
        restocked = true;
      }
      await deps.api.addToShow(item.whatnotProductId, show.whatnotShowId);
      await prisma.wnShowItem.create({ data: { showId: toShowId, itemId: id } });
      await prisma.wnItem.update({ where: { id }, data: { status: "LISTED" } });
      out.push({ itemId: id, number, outcome: restocked ? "restocked" : "added" });
    } catch (e) {
      out.push({ itemId: id, number, outcome: "failed", message: describePushError(e) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Prices
// ---------------------------------------------------------------------------

/** Clearance items are set to this and stay there (spec "Pricing"). */
export const CLEARANCE_PRICE = 2;

export function validPrice(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= 9999;
}

/**
 * Changes prices in the app and marks items on Whatnot as "needs update"; the push screen then sends them with
 * `PATCH /products`. Sold and deleted items are never changed.
 */
export async function setPrice(itemIds: string[], price: number) {
  if (!validPrice(price)) throw new ShowError("A price is a whole number of dollars, 1 to 9999.");
  const where = { id: { in: itemIds }, status: { notIn: ["SOLD", "DELETED"] as ("SOLD" | "DELETED")[] }, numberValue: { not: null } } satisfies Prisma.WnItemWhereInput;
  const onWhatnot = await prisma.wnItem.updateMany({ where: { ...where, whatnotProductId: { not: null } }, data: { price, whatnotSyncPending: true, whatnotSyncError: null } });
  const local = await prisma.wnItem.updateMany({ where: { ...where, whatnotProductId: null }, data: { price } });
  return { changed: onWhatnot.count + local.count, toSend: onWhatnot.count };
}

export interface BulkPriceFilter {
  seriesCode?: number | null;
  typeKey?: string | null;
}

export type BulkPriceChange = { mode: "set"; price: number } | { mode: "adjust"; dollars: number };

/** Items a bulk change would touch, so it can be previewed before it is applied. */
export async function bulkPriceMatches(f: BulkPriceFilter) {
  if (f.seriesCode == null && !f.typeKey) throw new ShowError("Pick a series or an item type.");
  return prisma.wnItem.findMany({
    where: {
      ...(f.seriesCode != null ? { seriesCode: f.seriesCode } : {}),
      ...(f.typeKey ? { typeKey: f.typeKey } : {}),
      status: { in: [...IN_SHOW_STATUSES, "FINALIZED"] },
      numberValue: { not: null },
    },
    select: { id: true, displayNumber: true, price: true },
    orderBy: [{ seriesCode: "asc" }, { numberValue: "asc" }, { numberSuffix: "asc" }],
  });
}

/** Bulk price change by series or type: set an exact price, or take dollars off or add them (never below $1). */
export async function bulkPriceChange(f: BulkPriceFilter, change: BulkPriceChange) {
  const matches = await bulkPriceMatches(f);
  if (change.mode === "set") {
    if (!validPrice(change.price)) throw new ShowError("A price is a whole number of dollars, 1 to 9999.");
    return setPrice(matches.map((m) => m.id), change.price);
  }
  if (!Number.isInteger(change.dollars) || change.dollars === 0 || Math.abs(change.dollars) > 500) throw new ShowError("Enter a whole number of dollars to add or take off.");
  let changed = 0;
  let toSend = 0;
  const byPrice = new Map<number, string[]>();
  for (const m of matches) {
    if (m.price == null) continue;
    const next = Math.min(9999, Math.max(1, m.price + change.dollars));
    if (next === m.price) continue;
    byPrice.set(next, [...(byPrice.get(next) ?? []), m.id]);
  }
  for (const [price, ids] of byPrice) {
    const r = await setPrice(ids, price);
    changed += r.changed;
    toSend += r.toSend;
  }
  return { changed, toSend };
}

// ---------------------------------------------------------------------------
// Aging list (spec Phase 3 section 6)
// ---------------------------------------------------------------------------

/** Items listed on Whatnot for more than `days` days and still unsold, oldest first. */
export async function agingItems(days: number, seriesCode?: number | null) {
  const cutoff = new Date(Date.now() - days * DAY);
  const rows = await prisma.wnItem.findMany({
    where: {
      status: { in: [...IN_SHOW_STATUSES] },
      pushStatus: "PUSHED",
      pushedAt: { lte: cutoff },
      ...(seriesCode != null ? { seriesCode } : {}),
    },
    orderBy: { pushedAt: "asc" },
    take: 500,
    include: { _count: { select: { showItems: true } } },
  });
  return rows.map((i) => ({
    id: i.id,
    number: i.displayNumber!,
    title: i.title ?? "",
    seriesCode: i.seriesCode,
    price: i.price,
    pushedAt: i.pushedAt!,
    daysListed: Math.floor((Date.now() - i.pushedAt!.getTime()) / DAY),
    shows: i._count.showItems,
  }));
}
