// Pure mapping from an OlliePod item to Whatnot Seller API request bodies (spec Phase 3 "Push").
//
// Category and attribute ids come from Whatnot's public taxonomy file
// (github.com/Whatnot-Inc/product-taxonomy, version 1.2.3, read 2026-12-04) and Ollie's existing
// products; see docs/WHATNOT_API_NOTES.md. Everything here is plain data and functions so it can be
// tested without the network or a database.

import { categoryFor, type AccessoryKind, type CategoryFamily } from "@/lib/listing/catalog";

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

/** Sub-category label (as stored on the item) to Whatnot category id. */
export const CATEGORY_IDS: Record<string, string> = {
  "Women's Contemporary": "146",
  "Women's True Vintage": "659",
  Y2K: "658",
  "Women's Shoes": "1842",
  "Contemporary Costume": "398",
  "Other Accessories": "240",
  "Midrange & Fashion Bags": "267",
  "Sunglasses & Eyewear": "2149",
};

interface CategoryAttrs {
  /** The category's own condition attribute (ENUM, no custom values). */
  condition: string;
  /** Values the API accepts for that condition attribute. */
  conditionValues: readonly string[];
  size?: string;
  brand?: string;
  color?: string;
  type?: string;
}

const FASHION_CONDITIONS = [
  "New With Tags",
  "New without Tags",
  "New with Defects",
  "Pre-owned - Excellent",
  "Pre-owned - Good",
  "Pre-owned - Fair",
  "Pre-owned - Damaged",
] as const;

const BAG_CONDITIONS = ["New With Tags", "New Without Tags", "New With Defects", "Excellent", "Very Good", "Good", "Fair", "Poor"] as const;

const ATTRS_BY_CATEGORY: Record<string, CategoryAttrs> = {
  // Women's Contemporary: Type is attribute 75.
  "146": { condition: "73", conditionValues: FASHION_CONDITIONS, size: "74", brand: "80", color: "972", type: "75" },
  // True Vintage and Y2K: Type is attribute 96824.
  "659": { condition: "73", conditionValues: FASHION_CONDITIONS, size: "74", brand: "80", color: "972", type: "96824" },
  "658": { condition: "73", conditionValues: FASHION_CONDITIONS, size: "74", brand: "80", color: "972", type: "96824" },
  // Women's Shoes: its own size attribute (values like "8W"); Type (heels, boots...) is not asked for.
  "1842": { condition: "73", conditionValues: FASHION_CONDITIONS, size: "39982", brand: "80", color: "972" },
  "398": { condition: "11639", conditionValues: ["New", "New with defects", "Pre-owned - Excellent", "Pre-owned - Good", "Pre-owned - Fair", "Pre-owned - Damaged"] },
  "240": { condition: "49268", conditionValues: BAG_CONDITIONS },
  "267": { condition: "559", conditionValues: BAG_CONDITIONS, brand: "560" },
  "2149": {
    condition: "49263",
    conditionValues: ["New With Tags", "New Without Tags", "New With Defects", "Pre-owned - Excellent", "Pre-owned - Very Good", "Pre-owned - Good", "Pre-owned - Fair", "Pre-owned - Poor"],
  },
};

export class MappingError extends Error {}

export interface ResolvedCategory {
  id: string;
  subCategory: string;
  family: CategoryFamily;
}

/**
 * The Whatnot category for an item. The stored sub-category wins when it is a known one; otherwise the
 * default for the series (spec "Whatnot category mapping"). Fails with a plain message, never guesses.
 */
export function resolveCategory(i: { seriesCode: number | null; accessoryKind: string | null; subCategory: string | null }): ResolvedCategory {
  const choice = categoryFor(i.seriesCode, (i.accessoryKind as AccessoryKind | null) ?? null);
  if (!choice) {
    throw new MappingError(i.seriesCode === 900 ? 'Series 900 needs "jewelry or accessory" chosen at review.' : "The item has no series.");
  }
  const sub = i.subCategory && choice.subCategories.includes(i.subCategory) ? i.subCategory : choice.subCategories[0];
  if (i.seriesCode === 200 && !(i.subCategory && choice.subCategories.includes(i.subCategory))) {
    throw new MappingError("Vintage items need True Vintage or Y2K chosen at review.");
  }
  const id = CATEGORY_IDS[sub];
  if (!id) throw new MappingError(`No Whatnot category id is known for "${sub}".`);
  return { id, subCategory: sub, family: choice.family };
}

// ---------------------------------------------------------------------------
// Condition: the spec's CSV words, translated to what the API accepts for that category
// ---------------------------------------------------------------------------

/** The API's own word for a condition, or throws. "Fair" in Women's Fashion is "Pre-owned - Fair" in the API. */
export function apiCondition(categoryId: string, csvCondition: string): string {
  const attrs = ATTRS_BY_CATEGORY[categoryId];
  if (!attrs) throw new MappingError(`Unknown category ${categoryId}.`);
  const want = csvCondition.trim().toLowerCase();
  const values = attrs.conditionValues;
  const exact = values.find((v) => v.toLowerCase() === want);
  if (exact) return exact;
  const prefixed = values.find((v) => v.toLowerCase() === `pre-owned - ${want}`);
  if (prefixed) return prefixed;
  throw new MappingError(`"${csvCondition}" is not a condition Whatnot accepts for this category.`);
}

// ---------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------

/** Our item type to Whatnot's "Type" value, for categories that have one. */
const TYPE_VALUES_75: Record<string, string> = {
  tops: "Tops",
  sweaters: "Sweaters",
  jackets: "Outerwear",
  kimonos: "Outerwear",
  vests: "Outerwear",
  dresses: "Dresses",
  rompers: "Jumpsuits",
  jeans: "Bottoms",
  pants: "Bottoms",
  skirts: "Bottoms",
  bras: "Intimates & Shapewear",
  swim: "Other",
};

const TYPE_VALUES_96824: Record<string, string> = {
  tops: "Tops",
  sweaters: "Sweaters & Knits",
  jackets: "Outerwear",
  kimonos: "Outerwear",
  vests: "Outerwear",
  dresses: "Dresses",
  rompers: "Jumpsuits",
  jeans: "Jeans",
  pants: "Pants",
  skirts: "Skirts",
  bras: "Intimates",
  swim: "Swimwear",
};

const COLOR_VALUES = ["Black", "White", "Gray", "Beige", "Cream", "Brown", "Blue", "Navy", "Red", "Pink", "Purple", "Orange", "Yellow", "Green", "Gold", "Silver", "Rose Gold", "Clear", "Multicolor"];

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** A listed color, matched to Whatnot's own words when it is one of them (custom values are allowed). */
export function colorValue(color: string | null | undefined): string | null {
  const c = (color ?? "").replace(/\s+/g, " ").trim();
  if (!c) return null;
  return COLOR_VALUES.find((v) => v.toLowerCase() === c.toLowerCase()) ?? titleCase(c);
}

/**
 * The Size attribute is a short filter value: the X code or letter size in brackets when the printed size has one
 * ("2 (2X)" -> "2X", "00 (M/L)" -> "M/L"), otherwise the size as printed. The full printed size stays in the
 * title and the description.
 */
export function sizeAttrValue(sizeDisplay: string | null | undefined): string | null {
  const s = (sizeDisplay ?? "").trim();
  if (!s) return null;
  const bracket = s.match(/\(([^)]+)\)\s*$/);
  return (bracket ? bracket[1] : s).trim() || null;
}

/** Women's shoe sizes are "8W", "8.5W". A plain number gets the W; anything else is sent as printed. */
export function shoeSizeValue(sizeRaw: string | null | undefined): string | null {
  const s = (sizeRaw ?? "").trim();
  if (!s) return null;
  return /^\d{1,2}(\.5)?$/.test(s) ? `${s}W` : s;
}

export interface AttributeInput {
  typeKey: string | null;
  brand: string | null;
  color: string | null;
  sizeRaw: string | null;
  sizeDisplay: string | null;
  condition: string;
}

export interface WhatnotAttribute {
  id: string;
  value: string;
}

export function buildAttributes(categoryId: string, i: AttributeInput): WhatnotAttribute[] {
  const attrs = ATTRS_BY_CATEGORY[categoryId];
  if (!attrs) throw new MappingError(`Unknown category ${categoryId}.`);
  const out: WhatnotAttribute[] = [{ id: attrs.condition, value: apiCondition(categoryId, i.condition) }];
  const brand = (i.brand ?? "").trim();
  if (attrs.brand && brand) out.push({ id: attrs.brand, value: brand });
  const size = categoryId === "1842" ? shoeSizeValue(i.sizeRaw) : sizeAttrValue(i.sizeDisplay);
  if (attrs.size && size) out.push({ id: attrs.size, value: size });
  const color = colorValue(i.color);
  if (attrs.color && color) out.push({ id: attrs.color, value: color });
  if (attrs.type && i.typeKey) {
    const table = attrs.type === "75" ? TYPE_VALUES_75 : TYPE_VALUES_96824;
    const t = table[i.typeKey];
    if (t) out.push({ id: attrs.type, value: t });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

export interface PushableItem {
  barcodeId: string | null;
  displayNumber: string | null;
  title: string | null;
  description: string | null;
  seriesCode: number | null;
  accessoryKind: string | null;
  subCategory: string | null;
  typeKey: string | null;
  brand: string | null;
  color: string | null;
  sizeRaw: string | null;
  sizeDisplay: string | null;
  condition: string | null;
  price: number | null;
}

/** Why an item cannot be pushed yet, in plain words; empty when it can. */
export function pushProblems(i: PushableItem, hasCover: boolean): string[] {
  const p: string[] = [];
  if (!i.barcodeId || !i.displayNumber) p.push("It has no number yet (finalize the batch first).");
  if (!i.title) p.push("It has no title.");
  if (!i.description) p.push("It has no description.");
  if (i.price == null || i.price <= 0) p.push("It has no price.");
  if (!hasCover) p.push("Its cover photo is not chosen (approve an AI cover or keep the original).");
  try {
    const cat = resolveCategory(i);
    if (!i.condition) p.push("It has no condition.");
    else apiCondition(cat.id, i.condition);
  } catch (e) {
    p.push(e instanceof MappingError ? e.message : "The category could not be worked out.");
  }
  return p;
}

export interface MediaInput {
  url: string;
  alt: string;
}

/** `POST /products` (spec "Listing settings": REDUCED profile, not hazardous, photos with the cover first). */
export function buildCreateBody(i: PushableItem, media: MediaInput[], dimensionProfileId: string) {
  const cat = resolveCategory(i);
  return {
    title: i.title!,
    description: i.description!,
    external_id: i.barcodeId!,
    category: { id: cat.id },
    attributes: buildAttributes(cat.id, {
      typeKey: i.typeKey,
      brand: i.brand,
      color: i.color,
      sizeRaw: i.sizeRaw,
      sizeDisplay: i.sizeDisplay,
      condition: i.condition!,
    }),
    media,
    dimension_profile: { id: dimensionProfileId },
    hazardous_material: "not_hazardous" as const,
  };
}

/** `PATCH /products/{id}` for an item that already exists on Whatnot: text, category and attributes. Photos are left alone. */
export function buildUpdateBody(i: PushableItem, dimensionProfileId: string) {
  const { media, ...rest } = buildCreateBody(i, [], dimensionProfileId);
  void media;
  return rest;
}

/** One variant: the item number in `sku`, the barcode ID in `external_id` (docs/DECISIONS.md 2026-12-01), the price. */
export function buildVariantPatch(variantId: string, i: { displayNumber: string; barcodeId: string; price: number }) {
  return { variants: [{ id: variantId, sku: i.displayNumber, external_id: i.barcodeId, price: { amount: `${i.price}.00`, currency: "USD" } }] };
}

/** `POST /inventory/set` for quantity 1. The key makes a retried push report `already_applied`. */
export function buildQuantityBody(variantId: string, quantity: number, idempotencyKey: string) {
  return { items: [{ variant_id: variantId, quantity, idempotency_key: idempotencyKey }] };
}

/** Auction only, always reserved for live (spec "Listing settings"). */
export const AUCTION_BODY = { transaction_type: "auction" } as const;

export function showsBody(strategy: "ADD" | "REMOVE", showIds: string[]) {
  if (showIds.length === 0 || showIds.length > 25) throw new MappingError("A show change takes 1 to 25 shows.");
  return { shows: { strategy, show_ids: showIds } };
}

/** True for the image URLs Whatnot serves its own copies from. */
export function isWhatnotHostedImage(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname;
    return host === "images.whatnot.com" || host.endsWith(".whatnot.com");
  } catch {
    return false;
  }
}
