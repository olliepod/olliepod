// Item numbering (spec "Decided: item numbers"). Pure: the database layer passes in the numbers
// that are currently live and gets back what to assign. Covered by numbering.test.ts, including
// the spec's required 501-510 test.
//
// Rules implemented here:
// - Usable numbers are the series range (501-599 for series 500, 001-099 for Ollie's Picks).
//   The x00 dividers and 000A are outside every range, so they can never be assigned.
// - Each new item gets the smallest unused plain number in its series.
// - Only when all 99 plain numbers are live do suffixes start: 501A, 502A ... 599A, then 501B ...
//   A plain number that frees up is always used before any suffix.
// - Numbers of sold or deleted items are free. Live items are never renumbered.
import { formatBarcodeId } from "./barcode";
import { SERIES, seriesByCode } from "./catalog";

export interface ItemNumber {
  value: number;
  /** "" for a plain number, otherwise one capital letter. */
  suffix: string;
}

export interface SeriesRange {
  rangeStart: number;
  rangeEnd: number;
}

/** Plain first, then A to Z. */
export const SUFFIXES: readonly string[] = ["", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/** Statuses whose number no longer belongs to the item (spec rule 5). */
export const RELEASED_STATUSES = ["SOLD", "DELETED"] as const;

export function isLiveStatus(status: string): boolean {
  return !(RELEASED_STATUSES as readonly string[]).includes(status);
}

export class NumberingExhaustedError extends Error {
  constructor(seriesCode: number) {
    super(`Series ${formatSeriesCode(seriesCode)} has no free numbers left, even with letters A to Z.`);
    this.name = "NumberingExhaustedError";
  }
}

export function formatSeriesCode(code: number): string {
  return String(code).padStart(3, "0");
}

/** { 501, "" } -> "501", { 1, "A" } -> "001A". */
export function formatItemNumber(n: ItemNumber): string {
  return String(n.value).padStart(3, "0") + n.suffix;
}

/** "501", "501a", "001A" -> ItemNumber. Null for anything else, including dividers (x00) and 000A. */
export function parseItemNumber(text: string): ItemNumber | null {
  const m = /^(\d{3})([A-Za-z]?)$/.exec(text.trim());
  if (!m) return null;
  const value = Number(m[1]);
  if (value % 100 === 0) return null;
  return { value, suffix: m[2].toUpperCase() };
}

/** The series a number belongs to: 1-99 -> 0, 501-599 -> 500. */
export function seriesCodeOf(value: number): number {
  return Math.floor(value / 100) * 100;
}

/** Suffixed numbers sort next to their plain twin: 501, 501A, 501B, 502. */
export function compareItemNumbers(a: ItemNumber, b: ItemNumber): number {
  return a.value - b.value || SUFFIXES.indexOf(a.suffix) - SUFFIXES.indexOf(b.suffix);
}

const keyOf = (n: ItemNumber) => `${n.value}${n.suffix}`;

/** Smallest free number: every plain number first, then every A, then every B, and so on. */
function takeNext(range: SeriesRange, used: Set<string>): ItemNumber | null {
  for (const suffix of SUFFIXES) {
    for (let value = range.rangeStart; value <= range.rangeEnd; value++) {
      const n = { value, suffix };
      if (!used.has(keyOf(n))) return n;
    }
  }
  return null;
}

function rangeFor(seriesCode: number): SeriesRange {
  const s = seriesByCode(seriesCode);
  if (!s) throw new Error(`Unknown series ${seriesCode}.`);
  return s;
}

/**
 * The next `count` numbers for new items in a series, in the order they should be handed out.
 * `live` is every number currently held by an unsold, undeleted item in that series.
 */
export function allocateNumbers(seriesCode: number, live: Iterable<ItemNumber>, count: number): ItemNumber[] {
  const range = rangeFor(seriesCode);
  const used = new Set([...live].map(keyOf));
  const out: ItemNumber[] = [];
  for (let i = 0; i < count; i++) {
    const n = takeNext(range, used);
    if (!n) throw new NumberingExhaustedError(seriesCode);
    used.add(keyOf(n));
    out.push(n);
  }
  return out;
}

export interface NumberedRecord {
  seriesCode: number | null;
  numberValue: number | null;
  numberSuffix: string;
  status: string;
}

/** Live numbers per series, from item records (the same filter as the database's partial unique index). */
export function liveNumbersBySeries(records: Iterable<NumberedRecord>): Map<number, ItemNumber[]> {
  const out = new Map<number, ItemNumber[]>();
  for (const r of records) {
    if (r.seriesCode == null || r.numberValue == null || !isLiveStatus(r.status)) continue;
    const list = out.get(r.seriesCode) ?? [];
    list.push({ value: r.numberValue, suffix: r.numberSuffix });
    out.set(r.seriesCode, list);
  }
  return out;
}

/**
 * Spec rule 6 (used in Phase 5): a returned item keeps its old number if nobody else holds it;
 * otherwise it is offered the smallest free number in its series, which Ollie must confirm.
 */
export function restockNumber(seriesCode: number, previous: ItemNumber, live: Iterable<ItemNumber>): { keep: true; number: ItemNumber } | { keep: false; proposed: ItemNumber } {
  const used = new Set([...live].map(keyOf));
  if (!used.has(keyOf(previous))) return { keep: true, number: previous };
  const n = takeNext(rangeFor(seriesCode), used);
  if (!n) throw new NumberingExhaustedError(seriesCode);
  return { keep: false, proposed: n };
}

// ---------------------------------------------------------------------------
// Finalize plan (spec Phase 1 section 6)
// ---------------------------------------------------------------------------

export interface FinalizeCandidate {
  id: string;
  stackPosition: number;
  status: string;
  seriesCode: number | null;
}

export type FinalizeRow =
  | { id: string; stackPosition: number; hold: true }
  | { id: string; stackPosition: number; hold: false; seriesCode: number; number: ItemNumber; displayNumber: string; barcodeId: string };

export interface FinalizePlan {
  rows: FinalizeRow[];
  /** The barcode sequence to store after this finalize. */
  nextBarcodeSeq: number;
}

/**
 * Numbers approved items in stack order (each gets the smallest free number in its series at
 * its turn) and gives every approved item the next barcode ID. Anything not approved is HOLD.
 */
export function planFinalize(items: readonly FinalizeCandidate[], liveBySeries: ReadonlyMap<number, readonly ItemNumber[]>, nextBarcodeSeq: number): FinalizePlan {
  const ordered = [...items].sort((a, b) => a.stackPosition - b.stackPosition);
  const used = new Map<number, Set<string>>();
  for (const s of SERIES) used.set(s.code, new Set((liveBySeries.get(s.code) ?? []).map(keyOf)));

  let seq = nextBarcodeSeq;
  const rows: FinalizeRow[] = ordered.map((item) => {
    if (item.status !== "APPROVED") return { id: item.id, stackPosition: item.stackPosition, hold: true };
    if (item.seriesCode == null) throw new Error(`Item ${item.stackPosition} is approved but has no series.`);
    const set = used.get(item.seriesCode);
    if (!set) throw new Error(`Item ${item.stackPosition} has an unknown series ${item.seriesCode}.`);
    const n = takeNext(rangeFor(item.seriesCode), set);
    if (!n) throw new NumberingExhaustedError(item.seriesCode);
    set.add(keyOf(n));
    return {
      id: item.id,
      stackPosition: item.stackPosition,
      hold: false,
      seriesCode: item.seriesCode,
      number: n,
      displayNumber: formatItemNumber(n),
      barcodeId: formatBarcodeId(seq++),
    };
  });
  return { rows, nextBarcodeSeq: seq };
}
