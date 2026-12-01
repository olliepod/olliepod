// Series, item types, prices, categories and conditions from docs/SPEC.md.
// Plain data, safe to import from client components. The database tables
// WnSeries / WnItemType are seeded from this file (see seed.ts), so this is
// the single source of truth.

export type MeasurementField = "ptp" | "waist" | "hips" | "length" | "ring";

export interface SeriesDef {
  code: number;
  name: string;
  /** First and last usable item numbers. The x00 dividers are never usable. */
  rangeStart: number;
  rangeEnd: number;
  /** Provisional (spec "Assumptions"): NWT toggle defaults on for series 100. */
  defaultNwt: boolean;
}

export const SERIES: readonly SeriesDef[] = [
  { code: 0, name: "Ollie's Picks", rangeStart: 1, rangeEnd: 99, defaultNwt: false },
  { code: 100, name: "New With Tags", rangeStart: 101, rangeEnd: 199, defaultNwt: true },
  { code: 200, name: "Vintage", rangeStart: 201, rangeEnd: 299, defaultNwt: false },
  { code: 300, name: "Outerwear & Layers", rangeStart: 301, rangeEnd: 399, defaultNwt: false },
  { code: 400, name: "Tops & Knitwear", rangeStart: 401, rangeEnd: 499, defaultNwt: false },
  { code: 500, name: "Dresses, Rompers & Jumpsuits", rangeStart: 501, rangeEnd: 599, defaultNwt: false },
  { code: 600, name: "Jeans & Bottoms", rangeStart: 601, rangeEnd: 699, defaultNwt: false },
  { code: 700, name: "Bras, Intimates & Swimwear", rangeStart: 701, rangeEnd: 799, defaultNwt: false },
  { code: 800, name: "Shoes", rangeStart: 801, rangeEnd: 899, defaultNwt: false },
  { code: 900, name: "Accessories & Jewelry", rangeStart: 901, rangeEnd: 999, defaultNwt: false },
];

export function seriesByCode(code: number | null | undefined): SeriesDef | undefined {
  if (code == null) return undefined;
  return SERIES.find((s) => s.code === code);
}

export interface ItemTypeDef {
  key: string;
  label: string;
  /** Suggested starting bid in whole dollars (spec pricing table). */
  suggestedPrice: number;
  measurementFields: readonly MeasurementField[];
  /** Bras, swim and accessories: the four fields exist but are optional. */
  measurementsOptional: boolean;
  /** Jeans never get an X code on the size. */
  noXCode: boolean;
}

const FOUR: readonly MeasurementField[] = ["ptp", "waist", "hips", "length"];

export const ITEM_TYPES: readonly ItemTypeDef[] = [
  { key: "tops", label: "Tops", suggestedPrice: 8, measurementFields: FOUR, measurementsOptional: false, noXCode: false },
  { key: "sweaters", label: "Sweaters & cardigans", suggestedPrice: 10, measurementFields: FOUR, measurementsOptional: false, noXCode: false },
  { key: "jackets", label: "Jackets, coats & blazers", suggestedPrice: 15, measurementFields: FOUR, measurementsOptional: false, noXCode: false },
  { key: "kimonos", label: "Kimonos", suggestedPrice: 10, measurementFields: FOUR, measurementsOptional: false, noXCode: false },
  { key: "vests", label: "Vests", suggestedPrice: 10, measurementFields: FOUR, measurementsOptional: false, noXCode: false },
  { key: "dresses", label: "Dresses", suggestedPrice: 12, measurementFields: FOUR, measurementsOptional: false, noXCode: false },
  { key: "rompers", label: "Rompers & jumpsuits", suggestedPrice: 12, measurementFields: FOUR, measurementsOptional: false, noXCode: false },
  { key: "jeans", label: "Jeans", suggestedPrice: 10, measurementFields: FOUR, measurementsOptional: false, noXCode: true },
  { key: "pants", label: "Pants & other bottoms", suggestedPrice: 10, measurementFields: FOUR, measurementsOptional: false, noXCode: false },
  { key: "skirts", label: "Skirts", suggestedPrice: 8, measurementFields: ["waist", "length"], measurementsOptional: false, noXCode: false },
  { key: "bras", label: "Bras & lingerie", suggestedPrice: 10, measurementFields: FOUR, measurementsOptional: true, noXCode: false },
  { key: "swim", label: "Swim", suggestedPrice: 8, measurementFields: FOUR, measurementsOptional: true, noXCode: false },
  { key: "shoes", label: "Shoes", suggestedPrice: 10, measurementFields: [], measurementsOptional: false, noXCode: false },
  { key: "accessories", label: "Accessories", suggestedPrice: 8, measurementFields: FOUR, measurementsOptional: true, noXCode: false },
  { key: "jewelry", label: "Jewelry", suggestedPrice: 12, measurementFields: ["length", "ring"], measurementsOptional: false, noXCode: false },
];

export function itemTypeByKey(key: string | null | undefined): ItemTypeDef | undefined {
  if (!key) return undefined;
  return ITEM_TYPES.find((t) => t.key === key);
}

/**
 * Suggested starting bid. NWT (100s) and Vintage/Y2K (200s) get no suggestion;
 * Ollie types a price. Ollie's Picks follow their item type.
 */
export function suggestedPrice(seriesCode: number | null | undefined, typeKey: string | null | undefined): number | null {
  if (seriesCode === 100 || seriesCode === 200) return null;
  return itemTypeByKey(typeKey)?.suggestedPrice ?? null;
}

// ---------------------------------------------------------------------------
// Whatnot category, sub-category and condition (spec "Whatnot category mapping")
// ---------------------------------------------------------------------------

export type AccessoryKind = "jewelry" | "accessory";
export type VintageKind = "true_vintage" | "y2k";

export type CategoryFamily = "womens_fashion" | "jewelry" | "bags_accessories";

export interface CategoryChoice {
  family: CategoryFamily;
  category: string;
  /** Sub-categories Ollie may pick; the first is the default. */
  subCategories: readonly string[];
}

export const VINTAGE_SUBCATEGORIES: Record<VintageKind, string> = {
  true_vintage: "Women's True Vintage",
  y2k: "Y2K",
};

export function categoryFor(seriesCode: number | null | undefined, accessoryKind: AccessoryKind | null | undefined): CategoryChoice | null {
  if (seriesCode == null) return null;
  if (seriesCode === 200) {
    return {
      family: "womens_fashion",
      category: "Women's Fashion",
      subCategories: [VINTAGE_SUBCATEGORIES.true_vintage, VINTAGE_SUBCATEGORIES.y2k],
    };
  }
  if (seriesCode === 800) {
    return { family: "womens_fashion", category: "Women's Fashion", subCategories: ["Women's Shoes"] };
  }
  if (seriesCode === 900) {
    if (accessoryKind === "jewelry") {
      return { family: "jewelry", category: "Jewelry", subCategories: ["Contemporary Costume"] };
    }
    if (accessoryKind === "accessory") {
      return {
        family: "bags_accessories",
        category: "Bags & Accessories",
        subCategories: ["Other Accessories", "Midrange & Fashion Bags", "Sunglasses & Eyewear"],
      };
    }
    return null; // the app asks "jewelry or accessory?" first
  }
  return { family: "womens_fashion", category: "Women's Fashion", subCategories: ["Women's Contemporary"] };
}

export interface ConditionRule {
  default: string;
  nwt: string;
  allowed: readonly string[];
}

export const CONDITIONS: Record<CategoryFamily, ConditionRule> = {
  womens_fashion: {
    default: "Pre-owned - Good",
    nwt: "New With Tags",
    allowed: ["New With Tags", "New without Tags", "New with Defects", "Pre-owned - Excellent", "Pre-owned - Good", "Fair", "Damaged"],
  },
  jewelry: {
    default: "Pre-owned - Good",
    nwt: "New",
    allowed: ["New", "New with defects", "Pre-owned - Excellent", "Pre-owned - Good", "Fair", "Damaged"],
  },
  bags_accessories: {
    default: "Good",
    nwt: "New With Tags",
    allowed: ["New With Tags", "New Without Tags", "New With Defects", "Excellent", "Very Good", "Good", "Fair", "Poor"],
  },
};

export function defaultCondition(family: CategoryFamily, isNwt: boolean): string {
  const rule = CONDITIONS[family];
  return isNwt ? rule.nwt : rule.default;
}
