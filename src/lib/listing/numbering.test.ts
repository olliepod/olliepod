import { describe, expect, it } from "vitest";
import {
  allocateNumbers,
  compareItemNumbers,
  formatItemNumber,
  liveNumbersBySeries,
  NumberingExhaustedError,
  parseItemNumber,
  planFinalize,
  restockNumber,
  seriesCodeOf,
  type FinalizeCandidate,
  type ItemNumber,
  type NumberedRecord,
} from "./numbering";

const fmt = (ns: ItemNumber[]) => ns.map(formatItemNumber);
const plain = (from: number, to: number): ItemNumber[] => Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, suffix: "" }));
const withSuffix = (from: number, to: number, suffix: string): ItemNumber[] => plain(from, to).map((n) => ({ ...n, suffix }));
const dress = (value: number, status: string, suffix = ""): NumberedRecord => ({ seriesCode: 500, numberValue: value, numberSuffix: suffix, status });

describe("required spec test: dresses 501-509, all sold except 502 and 507", () => {
  const records = [501, 502, 503, 504, 505, 506, 507, 508, 509].map((v) => dress(v, v === 502 || v === 507 ? "LISTED" : "SOLD"));

  it("the next eight new dresses are 501, 503, 504, 505, 506, 508, 509, 510, in that order", () => {
    const live = liveNumbersBySeries(records).get(500) ?? [];
    expect(fmt(allocateNumbers(500, live, 8))).toEqual(["501", "503", "504", "505", "506", "508", "509", "510"]);
  });

  it("gives the same answer through the finalize plan, in stack order", () => {
    const batch: FinalizeCandidate[] = Array.from({ length: 8 }, (_, i) => ({ id: `new${i + 1}`, stackPosition: i + 1, status: "APPROVED", seriesCode: 500 }));
    const plan = planFinalize(batch, liveNumbersBySeries(records), 1);
    expect(plan.rows.map((r) => (r.hold ? "HOLD" : r.displayNumber))).toEqual(["501", "503", "504", "505", "506", "508", "509", "510"]);
  });
});

describe("allocateNumbers", () => {
  it("starts at the bottom of an empty series", () => {
    expect(fmt(allocateNumbers(500, [], 3))).toEqual(["501", "502", "503"]);
    expect(fmt(allocateNumbers(900, [], 1))).toEqual(["901"]);
  });

  it("pads Ollie's Picks to three digits: 001 to 099", () => {
    expect(fmt(allocateNumbers(0, [], 2))).toEqual(["001", "002"]);
    expect(fmt(allocateNumbers(0, plain(1, 98), 1))).toEqual(["099"]);
  });

  it("never hands out a divider (x00) or crosses into the next series", () => {
    const all = allocateNumbers(500, [], 99);
    expect(all[0]).toEqual({ value: 501, suffix: "" });
    expect(all[98]).toEqual({ value: 599, suffix: "" });
    expect(all.some((n) => n.value % 100 === 0)).toBe(false);
    expect(fmt(allocateNumbers(0, [], 99)).includes("000")).toBe(false);
  });

  it("uses suffix A only once all 99 plain numbers are live: 501A, 502A ...", () => {
    expect(fmt(allocateNumbers(500, plain(501, 599), 3))).toEqual(["501A", "502A", "503A"]);
  });

  it("uses the smallest free A when some A numbers are taken", () => {
    const live = [...plain(501, 599), { value: 501, suffix: "A" }, { value: 503, suffix: "A" }];
    expect(fmt(allocateNumbers(500, live, 3))).toEqual(["502A", "504A", "505A"]);
  });

  it("goes to B only when every A is live, then C", () => {
    expect(fmt(allocateNumbers(500, [...plain(501, 599), ...withSuffix(501, 599, "A")], 2))).toEqual(["501B", "502B"]);
    expect(fmt(allocateNumbers(500, [...plain(501, 599), ...withSuffix(501, 599, "A"), ...withSuffix(501, 599, "B")], 1))).toEqual(["501C"]);
  });

  it("uses a plain number that frees up before any suffix", () => {
    // Series was full, 501A and 502A were handed out, then 550 sold.
    const live = [...plain(501, 599).filter((n) => n.value !== 550), { value: 501, suffix: "A" }, { value: 502, suffix: "A" }];
    expect(fmt(allocateNumbers(500, live, 2))).toEqual(["550", "503A"]);
  });

  it("does not hand out the same number twice within one call", () => {
    const out = fmt(allocateNumbers(500, plain(501, 595), 10));
    expect(new Set(out).size).toBe(10);
    expect(out).toEqual(["596", "597", "598", "599", "501A", "502A", "503A", "504A", "505A", "506A"]);
  });

  it("throws plainly when a series is completely full", () => {
    const full = ["", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].flatMap((s) => withSuffix(501, 599, s));
    expect(() => allocateNumbers(500, full, 1)).toThrow(NumberingExhaustedError);
    expect(() => allocateNumbers(500, full, 1)).toThrow("Series 500 has no free numbers left");
  });

  it("rejects an unknown series", () => {
    expect(() => allocateNumbers(1000, [], 1)).toThrow("Unknown series");
  });
});

describe("liveNumbersBySeries", () => {
  it("frees numbers of sold and deleted items only", () => {
    const live = liveNumbersBySeries([
      dress(501, "SOLD"),
      dress(502, "DELETED"),
      dress(503, "FINALIZED"),
      dress(504, "PUSHED"),
      dress(505, "LISTED"),
      dress(506, "UNSOLD"),
      dress(507, "RETURNED"),
      { seriesCode: 500, numberValue: null, numberSuffix: "", status: "APPROVED" },
      { seriesCode: 400, numberValue: 401, numberSuffix: "", status: "FINALIZED" },
    ]);
    expect(fmt(live.get(500) ?? [])).toEqual(["503", "504", "505", "506", "507"]);
    expect(fmt(live.get(400) ?? [])).toEqual(["401"]);
  });

  it("keeps suffixes distinct from their plain twin", () => {
    const live = liveNumbersBySeries([dress(501, "LISTED"), dress(501, "LISTED", "A")]);
    expect(fmt(live.get(500) ?? [])).toEqual(["501", "501A"]);
  });
});

describe("format, parse and sort", () => {
  it("round-trips numbers", () => {
    for (const s of ["001", "099", "501", "501A", "599Z", "999"]) expect(formatItemNumber(parseItemNumber(s)!)).toBe(s);
    expect(parseItemNumber(" 501a ")).toEqual({ value: 501, suffix: "A" });
  });

  it("refuses dividers, 000A and malformed text", () => {
    for (const s of ["000", "000A", "100", "500", "900", "50", "5011", "501AB", "", "abc"]) expect(parseItemNumber(s)).toBeNull();
  });

  it("sorts suffixed numbers next to their plain twin: 501, 501A, 502", () => {
    const sorted = ["502", "501A", "501", "502A", "501B", "499"].map((s) => parseItemNumber(s)!).sort(compareItemNumbers);
    expect(fmt(sorted)).toEqual(["499", "501", "501A", "501B", "502", "502A"]);
  });

  it("knows which series a number belongs to", () => {
    expect(seriesCodeOf(1)).toBe(0);
    expect(seriesCodeOf(99)).toBe(0);
    expect(seriesCodeOf(501)).toBe(500);
    expect(seriesCodeOf(999)).toBe(900);
  });
});

describe("restockNumber (spec rule 6)", () => {
  it("keeps the old number when it is still free", () => {
    expect(restockNumber(500, { value: 503, suffix: "" }, plain(501, 502))).toEqual({ keep: true, number: { value: 503, suffix: "" } });
  });

  it("proposes the smallest free number when someone else now holds it", () => {
    expect(restockNumber(500, { value: 501, suffix: "" }, [{ value: 501, suffix: "" }, { value: 502, suffix: "" }])).toEqual({ keep: false, proposed: { value: 503, suffix: "" } });
  });
});

describe("planFinalize", () => {
  const item = (pos: number, seriesCode: number | null, status = "APPROVED"): FinalizeCandidate => ({ id: `i${pos}`, stackPosition: pos, status, seriesCode });

  it("numbers approved items in stack order, per series, and holds the rest", () => {
    const plan = planFinalize([item(4, 500), item(1, 500), item(2, 400), item(3, 500, "DRAFT"), item(5, 400)], new Map(), 1);
    expect(plan.rows.map((r) => [r.stackPosition, r.hold ? "HOLD" : r.displayNumber])).toEqual([
      [1, "501"],
      [2, "401"],
      [3, "HOLD"],
      [4, "502"],
      [5, "402"],
    ]);
  });

  it("gives barcode IDs to approved items only, in stack order, and advances the sequence", () => {
    const plan = planFinalize([item(1, 500), item(2, 500, "DRAFT"), item(3, 400)], new Map(), 41);
    expect(plan.rows.map((r) => (r.hold ? null : r.barcodeId))).toEqual(["OP000041", null, "OP000042"]);
    expect(plan.nextBarcodeSeq).toBe(43);
  });

  it("fills gaps left by sold items and skips live numbers from other batches", () => {
    const live = new Map([[500, [{ value: 501, suffix: "" }, { value: 503, suffix: "" }]]]);
    const plan = planFinalize([item(1, 500), item(2, 500), item(3, 500)], live, 1);
    expect(plan.rows.map((r) => (r.hold ? "HOLD" : r.displayNumber))).toEqual(["502", "504", "505"]);
  });

  it("holds everything when nothing is approved, and leaves the sequence alone", () => {
    const plan = planFinalize([item(1, 500, "DRAFT"), item(2, null, "DRAFT")], new Map(), 7);
    expect(plan.rows.every((r) => r.hold)).toBe(true);
    expect(plan.nextBarcodeSeq).toBe(7);
  });

  it("refuses an approved item without a series", () => {
    expect(() => planFinalize([item(1, null)], new Map(), 1)).toThrow("no series");
  });

  it("numbers Ollie's Picks 001 upward", () => {
    const plan = planFinalize([item(1, 0), item(2, 0)], new Map(), 1);
    expect(plan.rows.map((r) => (r.hold ? "HOLD" : r.displayNumber))).toEqual(["001", "002"]);
  });
});
