import { describe, expect, it } from "vitest";
import { buildPreview, normalizeNumber, type MeasurementEntry, type PreviewItem } from "./measure";

const item = (over: Partial<PreviewItem> & { displayNumber: string }): PreviewItem => ({
  id: `id-${over.displayNumber}`,
  typeKey: "dresses",
  title: `${over.displayNumber} | NWT | TORRID | 2 (2X) | Black Maxi Dress`,
  isNwt: true,
  brand: "Torrid",
  sizeDisplay: "2 (2X)",
  descPhrase: "Black Maxi Dress",
  material: "95% polyester, 5% spandex",
  flaws: null,
  noFlaws: true,
  ptp: null,
  waist: null,
  hips: null,
  length: null,
  ringSize: null,
  ...over,
});
const entry = (over: Partial<MeasurementEntry>): MeasurementEntry => ({ item_number: null, ptp: null, waist: null, hips: null, length: null, ring_size: null, unparsed_text: null, ...over });
const opts = { titleMax: 140, brandUppercase: true };

describe("normalizeNumber", () => {
  it.each([
    ["503", "503"],
    [" #501a ", "501A"],
    ["5", "005"],
    ["12", "012"],
  ])("%s -> %s", (raw, out) => expect(normalizeNumber(raw)).toBe(out));
  it.each(["", null, "five", "5031", "500", "000", "12A3"])("%s is not a number", (raw) => expect(normalizeNumber(raw)).toBeNull());
});

describe("buildPreview", () => {
  it("matches the spec example: PTP goes after the size in the new title", () => {
    const rows = buildPreview([entry({ item_number: "503", ptp: 24, length: 30 })], [item({ displayNumber: "503" })], opts);
    expect(rows[0]).toMatchObject({ status: "ok", itemId: "id-503", fields: { ptp: 24, length: 30 } });
    expect(rows[0].newTitle).toBe('503 | NWT | TORRID | 2 (2X) PTP 24" | Black Maxi Dress');
    expect(rows[0].newDescription).toContain("Measurements (inches): PTP 24, Length 30");
  });

  it("handles several items and keeps the current title for comparison", () => {
    const rows = buildPreview(
      [entry({ item_number: "503", ptp: 24 }), entry({ item_number: "412", ptp: 22, waist: 20, length: 26 })],
      [item({ displayNumber: "503" }), item({ displayNumber: "412", isNwt: false })],
      opts,
    );
    expect(rows.map((r) => r.status)).toEqual(["ok", "ok"]);
    expect(rows[1].newTitle).toBe('412 | TORRID | 2 (2X) PTP 22" | Black Maxi Dress');
    expect(rows[1].currentTitle).toContain("412");
  });

  it("flags an unknown or sold number instead of guessing", () => {
    const rows = buildPreview([entry({ item_number: "999", ptp: 20 })], [item({ displayNumber: "503" })], opts);
    expect(rows[0].status).toBe("flagged");
    expect(rows[0].warnings[0]).toContain("No unsold item is numbered 999");
    expect(rows[0].itemId).toBeNull();
  });

  it("says what it heard and why nothing matched", () => {
    const rows = buildPreview([entry({ item_number: "501", ptp: 24, length: 30 })], [item({ displayNumber: "503" })], opts);
    expect(rows[0].warnings).toEqual(["No unsold item is numbered 501. Check the batch's Numbers list for the right number.", "Heard: PTP 24, length 30."]);
  });

  it("explains that numbers come at finalize when no item has one yet", () => {
    const rows = buildPreview([entry({ item_number: "501", ptp: 24 })], [], { ...opts, anyNumbered: false });
    expect(rows[0].warnings[0]).toContain("No item has a number yet");
    expect(rows[0].warnings[1]).toBe("Heard: PTP 24.");
  });

  it("flags entries with no number or an unreadable number", () => {
    const rows = buildPreview([entry({ ptp: 20 }), entry({ item_number: "five", ptp: 20 })], [item({ displayNumber: "503" })], opts);
    expect(rows.map((r) => r.status)).toEqual(["flagged", "flagged"]);
  });

  it("surfaces text the AI could not understand and does not apply it", () => {
    const rows = buildPreview([entry({ item_number: "503", ptp: 24, unparsed_text: "something about the hem" })], [item({ displayNumber: "503" })], opts);
    expect(rows[0].status).toBe("ok");
    expect(rows[0].warnings.join(" ")).toContain("something about the hem");
  });

  it("ignores fields a type does not use and says so: skirts take waist and length", () => {
    const rows = buildPreview([entry({ item_number: "601", ptp: 20, waist: 18, length: 24 })], [item({ displayNumber: "601", typeKey: "skirts" })], opts);
    expect(rows[0].fields).toEqual({ waist: 18, length: 24 });
    expect(rows[0].warnings.join(" ")).toContain("does not use PTP");
    expect(rows[0].newTitle).not.toContain("PTP");
  });

  it("flags an item that gets nothing applicable (shoes)", () => {
    const rows = buildPreview([entry({ item_number: "801", length: 10 })], [item({ displayNumber: "801", typeKey: "shoes" })], opts);
    expect(rows[0].status).toBe("flagged");
    expect(rows[0].warnings.join(" ")).toContain("Nothing to apply");
  });

  it("rejects implausible values", () => {
    const rows = buildPreview([entry({ item_number: "503", ptp: 240, waist: 20 })], [item({ displayNumber: "503" })], opts);
    expect(rows[0].fields).toEqual({ waist: 20 });
    expect(rows[0].warnings.join(" ")).toContain("PTP 240 does not look right");
  });

  it("jewelry takes a ring size as text", () => {
    const rows = buildPreview([entry({ item_number: "901", ring_size: "7" })], [item({ displayNumber: "901", typeKey: "jewelry" })], opts);
    expect(rows[0].fields).toEqual({ ringSize: "7" });
    expect(rows[0].newDescription).toContain("Ring size 7");
  });

  it("a repeated item builds on the earlier entry and warns", () => {
    const rows = buildPreview([entry({ item_number: "503", ptp: 24 }), entry({ item_number: "503", length: 30 })], [item({ displayNumber: "503" })], opts);
    expect(rows[1].warnings.join(" ")).toContain("more than once");
    expect(rows[1].newTitle).toContain('PTP 24"');
    expect(rows[1].newDescription).toContain("PTP 24, Length 30");
  });

  it("keeps measurements already on the item when only one field is added", () => {
    const rows = buildPreview([entry({ item_number: "503", waist: 20 })], [item({ displayNumber: "503", ptp: 24 })], opts);
    expect(rows[0].newDescription).toContain("PTP 24, Waist 20");
  });

  it("shortens only the description phrase when the new title is too long", () => {
    const rows = buildPreview([entry({ item_number: "503", ptp: 24 })], [item({ displayNumber: "503", descPhrase: "Black Floral Maxi Dress With Pockets" })], { titleMax: 50, brandUppercase: true });
    expect(rows[0].newTitle!.length).toBeLessThanOrEqual(50);
    expect(rows[0].newTitle!.startsWith('503 | NWT | TORRID | 2 (2X) PTP 24" | Black')).toBe(true);
  });
});
