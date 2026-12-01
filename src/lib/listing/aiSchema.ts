// The structured result of one AI reading (spec Phase 1 section 4) and the rules for applying it.
// Pure: no SDK, no database. The AI only extracts fields; code decides what goes on the listing.
import { z } from "zod";
import { ITEM_TYPES } from "./catalog";

const typeKeys = ITEM_TYPES.map((t) => t.key) as [string, ...string[]];

const Confidence = z.number().nullable();

export const AiReadingSchema = z.object({
  /** One of the item type keys, or null if it cannot be told. A suggestion only; Ollie confirms. */
  item_type: z.enum(typeKeys).nullable(),
  color: z.string().nullable(),
  brand: z.string().nullable(),
  /** The size exactly as printed on the tag. Null if no tag is visible or it cannot be read. */
  size: z.string().nullable(),
  material: z.string().nullable(),
  /** 1-based number of the photo that shows the size tag, or null. */
  size_tag_photo: z.number().int().nullable(),
  material_tag_photo: z.number().int().nullable(),
  /** 1-based number of the best cover photo (whole item, clear, front). */
  cover_photo: z.number().int().nullable(),
  /** Short phrase: color and item, e.g. "Black Maxi Dress". No brand, no size. */
  description_phrase: z.string().nullable(),
  confidence: z.object({
    item_type: Confidence,
    color: Confidence,
    brand: Confidence,
    size: Confidence,
    material: Confidence,
    description_phrase: Confidence,
  }),
});

export type AiReading = z.infer<typeof AiReadingSchema>;

export const AI_SYSTEM_PROMPT = `You read photos of ONE secondhand clothing item for a resale listing.
The photos are numbered in the order given. Return only what you can actually see.

Rules:
- Never guess. If something is not visible or not legible, return null for it. A tag you cannot read is null, not your best attempt.
- "size" is copied exactly as printed on the size tag (for example "2", "18/20", "XL", "00"). Do not convert, translate or add anything.
- "material" is the fiber content text from the care tag (for example "95% polyester, 5% spandex"), copied as printed. Null if there is no readable care tag.
- "brand" is the brand printed on a tag or label. Null if none is visible. Do not infer a brand from the style of the garment.
- "size_tag_photo" and "material_tag_photo" are the photo numbers where those tags appear (they may be the same photo). Null if not shown.
- "cover_photo" is the clearest photo of the whole item, front view.
- "item_type" must be one of the allowed keys, or null if unsure.
- "description_phrase" is a short Title Case phrase of color and item, 2 to 4 words, such as "Black Maxi Dress" or "Floral Tank Top". No brand, no size, no condition words.
- "confidence" values are between 0 and 1 for each field; use null where the field itself is null.
- Photos of a flaw, a detail or the back of the item still belong to this item. Ignore anything else in the background.

Allowed item_type keys: ${ITEM_TYPES.map((t) => `${t.key} (${t.label})`).join("; ")}.`;

/** Photo indices from the model must point at a real photo. */
function validIndex(n: number | null, count: number): number | null {
  return n != null && Number.isInteger(n) && n >= 1 && n <= count ? n : null;
}

function clean(s: string | null): string | null {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t ? t : null;
}

export interface ItemFieldsForAi {
  brand: string | null;
  sizeRaw: string | null;
  material: string | null;
  color: string | null;
  descPhrase: string | null;
}

export interface PhotoRef {
  id: string;
  kind: string;
}

export interface AiApplyPlan {
  /** Fields to write on the item. Only fields Ollie has not already filled in. */
  fields: Partial<ItemFieldsForAi>;
  /** New kind per photo id; photos not listed keep their kind. */
  kinds: Record<string, "COVER" | "SIZE_TAG" | "MATERIAL_TAG" | "DETAIL">;
  /** Photo ids in their new order: the cover photo first, the rest unchanged. */
  order: string[];
}

/** Decides what a reading changes. Never overwrites a value that is already filled in. */
export function planApply(item: ItemFieldsForAi, photos: readonly PhotoRef[], ai: AiReading): AiApplyPlan {
  const fields: Partial<ItemFieldsForAi> = {};
  const fill = <K extends keyof ItemFieldsForAi>(key: K, value: string | null) => {
    const v = clean(value);
    if (v && !(item[key] ?? "").trim()) fields[key] = v;
  };
  fill("brand", ai.brand);
  fill("sizeRaw", ai.size);
  fill("material", ai.material);
  fill("color", ai.color);
  fill("descPhrase", ai.description_phrase);

  const n = photos.length;
  const sizeIdx = validIndex(ai.size_tag_photo, n);
  const matIdx = validIndex(ai.material_tag_photo, n);
  const coverIdx = validIndex(ai.cover_photo, n) ?? (n > 0 ? 1 : null);

  const kinds: AiApplyPlan["kinds"] = {};
  photos.forEach((p) => {
    if (p.kind !== "SEPARATOR") kinds[p.id] = "DETAIL";
  });
  if (matIdx) kinds[photos[matIdx - 1].id] = "MATERIAL_TAG";
  if (sizeIdx) kinds[photos[sizeIdx - 1].id] = "SIZE_TAG";
  if (coverIdx) kinds[photos[coverIdx - 1].id] = "COVER";

  const order = photos.map((p) => p.id);
  if (coverIdx && coverIdx > 1) {
    const [cover] = order.splice(coverIdx - 1, 1);
    order.unshift(cover);
  }
  return { fields, kinds, order };
}
