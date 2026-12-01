// What must be true before an item can be approved (spec Phase 1 section 5).
import { categoryFor, CONDITIONS, type AccessoryKind } from "./catalog";

export interface ApprovalInput {
  seriesCode: number | null;
  typeKey: string | null;
  sizeRaw: string | null;
  descPhrase: string | null;
  flaws: string | null;
  noFlaws: boolean;
  price: number | null;
  condition: string | null;
  subCategory: string | null;
  accessoryKind: string | null;
  photoCount: number;
}

/** Returns a list of plain-language problems; empty means the item can be approved. */
export function approvalProblems(i: ApprovalInput): string[] {
  const p: string[] = [];
  if (i.seriesCode == null) p.push("Pick a series.");
  if (!i.typeKey) p.push("Pick an item type.");
  if (!(i.sizeRaw ?? "").trim()) p.push("Add a size (type it if there is no tag).");
  if (!(i.descPhrase ?? "").trim()) p.push("Add a short description, like “Black Maxi Dress”.");
  if (!i.noFlaws && !(i.flaws ?? "").trim()) p.push("Type the flaws, or tap “No flaws”.");
  if (i.price == null || !Number.isInteger(i.price) || i.price < 1) p.push("Enter a price in whole dollars.");
  if (i.photoCount < 1) p.push("This item has no photos.");

  if (i.seriesCode === 900 && i.accessoryKind !== "jewelry" && i.accessoryKind !== "accessory") {
    p.push("Choose jewelry or accessory.");
  }
  const cat = categoryFor(i.seriesCode, (i.accessoryKind as AccessoryKind | null) ?? null);
  if (cat) {
    if (i.seriesCode === 200 && !(i.subCategory && cat.subCategories.includes(i.subCategory))) {
      p.push("Choose True Vintage or Y2K.");
    }
    if (!i.condition) p.push("Pick a condition.");
    else if (!CONDITIONS[cat.family].allowed.includes(i.condition)) p.push("Pick a condition from the list.");
  }
  return p;
}
