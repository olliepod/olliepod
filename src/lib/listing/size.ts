// Size mapper (spec "Size rules"). Deterministic: the AI only reads the tag,
// this code decides how the size is printed.
import { itemTypeByKey } from "./catalog";

export interface SizeResult {
  /** What goes in the title and description. Empty string when there is no size. */
  display: string;
  /** True when the rule table did not cover this size, so the review screen highlights it. */
  flagged: boolean;
  reason?: string;
}

const TORRID: Record<string, string> = {
  "00": "00 (M/L)",
  "0": "0 (XL)",
  "1": "1 (1X)",
  "2": "2 (2X)",
  "3": "3 (3X)",
  "4": "4 (4X)",
  "5": "5 (5X)",
  "6": "6 (6X)",
};

/** Plus-size X code for a numeric size, per the spec table. */
const X_CODE: Record<number, string> = {
  14: "1X",
  16: "1X",
  18: "2X",
  20: "2X",
  22: "3X",
  24: "3X",
  26: "4X",
  28: "4X",
  30: "5X",
  32: "6X",
};

// "XL", "2X", "3XL", "XS", "S", "M", "L", "OS" and similar: printed as on the tag.
const LETTER_SIZE = /^(?:\d?X{1,3}L?|\d?X{1,3}S|XS|S|M|L|OS|OSFA|ONE SIZE)$/i;
// "18", "14/16", "18-20"
const NUMERIC_SIZE = /^\d{1,2}(?:\s*[/-]\s*\d{1,2})?$/;

export function isTorrid(brand: string | null | undefined): boolean {
  return (brand ?? "").trim().toLowerCase() === "torrid";
}

export function mapSize(input: { raw: string | null | undefined; brand?: string | null; typeKey?: string | null }): SizeResult {
  const raw = (input.raw ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return { display: "", flagged: true, reason: "No size" };

  const asPrinted = (flagged: boolean, reason?: string): SizeResult => ({ display: raw, flagged, reason });

  // Jeans (Torrid included) never get an X code: tag size only.
  if (itemTypeByKey(input.typeKey)?.noXCode) return asPrinted(false);

  if (LETTER_SIZE.test(raw)) return asPrinted(false);

  if (isTorrid(input.brand)) {
    const hit = TORRID[raw];
    if (hit) return { display: hit, flagged: false };
    return asPrinted(true, "Torrid size not in the table");
  }

  if (NUMERIC_SIZE.test(raw)) {
    const nums = raw.split(/[/-]/).map((n) => Number(n.trim()));
    if (nums.every((n) => n < 14)) return asPrinted(true, "Below 14");
    const codes = nums.map((n) => X_CODE[n]);
    if (codes.every((c) => c !== undefined && c === codes[0])) {
      return { display: `${raw} (${codes[0]})`, flagged: false };
    }
    return asPrinted(true, "Size not in the table");
  }

  return asPrinted(true, "Size not in the table");
}
