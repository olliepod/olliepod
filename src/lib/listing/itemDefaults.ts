// What changes on an item card when Ollie taps a series, type, NWT or accessory kind.
// Pure, so the review screen and its tests share one set of rules.
import {
  CONDITIONS,
  categoryFor,
  defaultCondition,
  seriesByCode,
  suggestedPrice,
  VINTAGE_SUBCATEGORIES,
  type AccessoryKind,
  type CategoryFamily,
} from "./catalog";

export interface CardState {
  seriesCode: number | null;
  typeKey: string | null;
  isNwt: boolean;
  accessoryKind: AccessoryKind | null;
  vintageKind: "true_vintage" | "y2k" | null;
  subCategory: string | null;
  condition: string | null;
  price: number | null;
}

export type CardPatch = Partial<CardState>;

function familyOf(s: Pick<CardState, "seriesCode" | "accessoryKind">): CategoryFamily | null {
  return categoryFor(s.seriesCode, s.accessoryKind)?.family ?? null;
}

/** True if the condition is one of the category defaults, i.e. Ollie has not picked something special. */
function isDefaultCondition(condition: string | null, family: CategoryFamily | null): boolean {
  if (!condition) return true;
  if (!family) return true;
  return condition === CONDITIONS[family].default || condition === CONDITIONS[family].nwt;
}

/** Fields that follow from the series/accessory/NWT choice: sub-category and condition. */
function recompute(next: CardState, prev: CardState): CardState {
  const cat = categoryFor(next.seriesCode, next.accessoryKind);
  const family = cat?.family ?? null;

  let subCategory = next.subCategory;
  if (!cat) subCategory = null;
  else if (next.seriesCode === 200) subCategory = next.vintageKind ? VINTAGE_SUBCATEGORIES[next.vintageKind] : null;
  else if (!subCategory || !cat.subCategories.includes(subCategory)) subCategory = cat.subCategories[0];

  let condition = next.condition;
  if (!family) condition = null;
  else if (!condition || !CONDITIONS[family].allowed.includes(condition) || (isDefaultCondition(prev.condition, familyOf(prev)) && isDefaultCondition(condition, family))) {
    condition = defaultCondition(family, next.isNwt);
  }
  return { ...next, subCategory, condition };
}

export function changeSeries(prev: CardState, seriesCode: number): CardState {
  const s = seriesByCode(seriesCode);
  const next: CardState = {
    ...prev,
    seriesCode,
    isNwt: s?.defaultNwt ?? false,
    accessoryKind: seriesCode === 900 ? prev.accessoryKind : null,
    vintageKind: seriesCode === 200 ? prev.vintageKind : null,
  };
  // The price follows the suggestion unless Ollie typed her own.
  const prevSuggestion = suggestedPrice(prev.seriesCode, prev.typeKey);
  const priceIsOurs = prev.price == null || prev.price === prevSuggestion;
  next.price = priceIsOurs ? suggestedPrice(seriesCode, prev.typeKey) : prev.price;
  return recompute(next, prev);
}

export function changeType(prev: CardState, typeKey: string): CardState {
  const next: CardState = { ...prev, typeKey };
  const prevSuggestion = suggestedPrice(prev.seriesCode, prev.typeKey);
  const priceIsOurs = prev.price == null || prev.price === prevSuggestion;
  next.price = priceIsOurs ? suggestedPrice(prev.seriesCode, typeKey) : prev.price;
  // Jewelry and accessories live in series 900; picking the type there answers "jewelry or accessory?".
  if (prev.seriesCode === 900 && (typeKey === "jewelry" || typeKey === "accessories")) {
    next.accessoryKind = typeKey === "jewelry" ? "jewelry" : "accessory";
  }
  return recompute(next, prev);
}

export function changeNwt(prev: CardState, isNwt: boolean): CardState {
  return recompute({ ...prev, isNwt }, prev);
}

export function changeAccessoryKind(prev: CardState, accessoryKind: AccessoryKind): CardState {
  return recompute({ ...prev, accessoryKind, subCategory: null }, prev);
}

export function changeVintageKind(prev: CardState, vintageKind: "true_vintage" | "y2k"): CardState {
  return recompute({ ...prev, vintageKind }, prev);
}

/** Turns a before/after pair into just the fields that changed, for saving. */
export function diffState(prev: CardState, next: CardState): CardPatch {
  const patch: CardPatch = {};
  for (const k of Object.keys(next) as (keyof CardState)[]) {
    if (prev[k] !== next[k]) (patch as Record<string, unknown>)[k] = next[k];
  }
  return patch;
}
