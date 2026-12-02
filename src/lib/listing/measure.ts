// Measurements screen logic (spec "Measurements screen"). Pure: the AI only turns text into
// entries; matching, validation, the preview and the new title are decided here.
import { z } from "zod";
import { itemTypeByKey, type MeasurementField } from "./catalog";
import { buildDescription } from "./description";
import { buildTitle } from "./title";

const num = z.number().nullable();

export const MeasurementParseSchema = z.object({
  entries: z.array(
    z.object({
      /** The item number as a string of digits plus an optional letter, e.g. "503" or "501A". Null if unclear. */
      item_number: z.string().nullable(),
      ptp: num,
      waist: num,
      hips: num,
      length: num,
      ring_size: z.string().nullable(),
      /** Text that could not be understood, kept so it is flagged instead of guessed. */
      unparsed_text: z.string().nullable(),
    }),
  ),
});
export type MeasurementParse = z.infer<typeof MeasurementParseSchema>;
export type MeasurementEntry = MeasurementParse["entries"][number];

export const MEASURE_SYSTEM_PROMPT = `You turn a seller's typed or dictated notes into measurement entries for clothing items.
Each item has a buyer-facing number of three digits with an optional letter (for example 503 or 501A).
Notes look like: "503 PTP 24 length 30. 412 PTP 22 waist 20 length 26."

Rules:
- Spoken numbers become digits: "five oh three" is 503, "four twelve" is 412, "five oh one A" is 501A.
- PTP means pit to pit. Fields are ptp, waist, hips, length (inches) and ring_size (text).
- "twenty four and a half" is 24.5.
- One entry per item number. If the same item appears twice, return two entries.
- Never guess. If an item number is unclear, return item_number null. If a measurement is unclear or you cannot tell which field it belongs to, leave that field null and put the unclear words in unparsed_text.
- Use null for every field that was not mentioned.`;

/** "503", " #501a ", "5" -> "503", "501A", "005". Null when it is not a valid number. */
export function normalizeNumber(raw: string | null | undefined): string | null {
  const m = /^#?\s*(\d{1,3})\s*([A-Za-z]?)$/.exec((raw ?? "").trim());
  if (!m) return null;
  const digits = m[1].padStart(3, "0");
  if (digits === "000" || digits.endsWith("00")) return null; // x00 numbers are dividers, never items
  return digits + m[2].toUpperCase();
}

export interface PreviewItem {
  id: string;
  displayNumber: string;
  typeKey: string | null;
  title: string | null;
  isNwt: boolean;
  brand: string | null;
  sizeDisplay: string | null;
  descPhrase: string | null;
  material: string | null;
  flaws: string | null;
  noFlaws: boolean;
  ptp: number | null;
  waist: number | null;
  hips: number | null;
  length: number | null;
  ringSize: string | null;
}

export type Fields = { ptp?: number; waist?: number; hips?: number; length?: number; ringSize?: string };

export interface PreviewRow {
  index: number;
  rawNumber: string | null;
  number: string | null;
  itemId: string | null;
  currentTitle: string | null;
  fields: Fields;
  newTitle: string | null;
  newDescription: string | null;
  warnings: string[];
  /** ok rows are applied on confirm; flagged rows are shown and skipped. */
  status: "ok" | "flagged";
}

const MAX_INCHES = 100;
const LABEL: Record<MeasurementField, string> = { ptp: "PTP", waist: "waist", hips: "hips", length: "length", ring: "ring size" };

export interface PreviewOptions {
  titleMax: number;
  brandUppercase: boolean;
  /** False when no item has a number at all yet (no batch finalized), for a clearer message. */
  anyNumbered?: boolean;
}

/** "PTP 24, length 30": what was understood, shown when an entry cannot be matched. */
function heard(e: MeasurementEntry): string {
  const bits: string[] = [];
  if (e.ptp != null) bits.push(`PTP ${e.ptp}`);
  if (e.waist != null) bits.push(`waist ${e.waist}`);
  if (e.hips != null) bits.push(`hips ${e.hips}`);
  if (e.length != null) bits.push(`length ${e.length}`);
  if (e.ring_size) bits.push(`ring size ${e.ring_size}`);
  return bits.join(", ");
}

export function buildPreview(entries: readonly MeasurementEntry[], items: readonly PreviewItem[], opts: PreviewOptions): PreviewRow[] {
  const byNumber = new Map(items.map((i) => [i.displayNumber, { ...i }]));
  const seen = new Set<string>();

  return entries.map((e, index) => {
    const warnings: string[] = [];
    const rawNumber = e.item_number;
    const number = normalizeNumber(rawNumber);
    const row: PreviewRow = { index, rawNumber, number, itemId: null, currentTitle: null, fields: {}, newTitle: null, newDescription: null, warnings, status: "flagged" };
    if (e.unparsed_text?.trim()) warnings.push(`Could not understand: “${e.unparsed_text.trim()}”.`);

    const understood = heard(e);
    if (!number) {
      warnings.push(rawNumber ? `“${rawNumber}” is not an item number.` : "No item number found.");
      if (understood) warnings.push(`Heard: ${understood}.`);
      return row;
    }
    const item = byNumber.get(number);
    if (!item) {
      warnings.push(
        opts.anyNumbered === false
          ? `No item has a number yet. Numbers are given when you finalize a batch, so add measurements after finalizing.`
          : `No unsold item is numbered ${number}. Check the batch's Numbers list for the right number.`,
      );
      if (understood) warnings.push(`Heard: ${understood}.`);
      return row;
    }
    row.itemId = item.id;
    row.currentTitle = item.title;
    if (seen.has(number)) warnings.push(`${number} appears more than once; later values win.`);
    seen.add(number);

    const type = itemTypeByKey(item.typeKey);
    const allowed: readonly MeasurementField[] = type?.measurementFields ?? [];
    const apply = (field: MeasurementField, value: number | string | null) => {
      if (value == null || value === "") return;
      if (!allowed.includes(field)) {
        warnings.push(`${type?.label ?? "This type"} does not use ${LABEL[field]}; ignored.`);
        return;
      }
      if (field === "ring") {
        row.fields.ringSize = String(value).trim();
        return;
      }
      const n = Number(value);
      if (!(n > 0 && n <= MAX_INCHES)) {
        warnings.push(`${LABEL[field]} ${value} does not look right; ignored.`);
        return;
      }
      row.fields[field as "ptp" | "waist" | "hips" | "length"] = n;
    };
    apply("ptp", e.ptp);
    apply("waist", e.waist);
    apply("hips", e.hips);
    apply("length", e.length);
    apply("ring", e.ring_size);

    if (Object.keys(row.fields).length === 0) {
      warnings.push("Nothing to apply.");
      return row;
    }

    // Later entries for the same item build on the earlier ones.
    Object.assign(item, {
      ptp: row.fields.ptp ?? item.ptp,
      waist: row.fields.waist ?? item.waist,
      hips: row.fields.hips ?? item.hips,
      length: row.fields.length ?? item.length,
      ringSize: row.fields.ringSize ?? item.ringSize,
    });
    row.newTitle = buildTitle({
      number: item.displayNumber,
      isNwt: item.isNwt,
      brand: item.brand,
      size: item.sizeDisplay,
      ptp: item.ptp,
      descPhrase: item.descPhrase,
      brandUppercase: opts.brandUppercase,
      maxLength: opts.titleMax,
    }).title;
    row.newDescription = buildDescription({
      isNwt: item.isNwt,
      size: item.sizeDisplay,
      material: item.material,
      typeKey: item.typeKey,
      ptp: item.ptp,
      waist: item.waist,
      hips: item.hips,
      length: item.length,
      ringSize: item.ringSize,
      flaws: item.flaws,
      noFlaws: item.noFlaws,
    });
    row.status = "ok";
    return row;
  });
}
