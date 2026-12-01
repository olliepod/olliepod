// Title builder (spec "Title format"):
//   NUMBER | NWT | BRAND | SIZE PTP n" | Description
// Built by code from fields. Only the description phrase is ever shortened.

export interface TitleInput {
  /** Display number, e.g. "503" or "501A". Before finalize, pass a placeholder. */
  number: string;
  isNwt: boolean;
  brand?: string | null;
  /** Size as printed by the size mapper. */
  size?: string | null;
  ptp?: number | string | null;
  descPhrase?: string | null;
  brandUppercase?: boolean;
  maxLength?: number;
}

export interface TitleResult {
  title: string;
  /** The description phrase had to be shortened (or dropped) to fit. */
  shortened: boolean;
  /** Still longer than maxLength after the phrase was dropped entirely. */
  overLimit: boolean;
}

/** 24 -> "24", 24.5 -> "24.5", "24.0" -> "24". */
export function formatInches(value: number | string): string {
  const n = typeof value === "string" ? Number(value) : value;
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

function fixedSections(i: TitleInput): string[] {
  const parts: string[] = [i.number];
  if (i.isNwt) parts.push("NWT");
  const brand = (i.brand ?? "").trim();
  if (brand) parts.push(i.brandUppercase === false ? brand : brand.toUpperCase());
  const size = (i.size ?? "").trim();
  const ptpNum = i.ptp == null || i.ptp === "" ? null : Number(i.ptp);
  if (size || ptpNum != null) {
    const sizePart = [size, ptpNum != null && !Number.isNaN(ptpNum) ? `PTP ${formatInches(ptpNum)}"` : ""].filter(Boolean).join(" ");
    if (sizePart) parts.push(sizePart);
  }
  return parts;
}

export function buildTitle(input: TitleInput): TitleResult {
  const fixed = fixedSections(input);
  const phrase = (input.descPhrase ?? "").replace(/\s+/g, " ").trim();
  const join = (desc: string) => [...fixed, ...(desc ? [desc] : [])].join(" | ");
  const full = join(phrase);
  const max = input.maxLength ?? 140;
  if (full.length <= max) return { title: full, shortened: false, overLimit: false };

  // Drop words from the end of the phrase only.
  const words = phrase.split(" ").filter(Boolean);
  while (words.length > 0) {
    words.pop();
    const candidate = join(words.join(" "));
    if (candidate.length <= max) return { title: candidate, shortened: true, overLimit: false };
  }
  const bare = join("");
  return { title: bare, shortened: phrase.length > 0, overLimit: bare.length > max };
}
