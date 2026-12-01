import { describe, expect, it } from "vitest";
import { mapSize } from "./size";
import { buildTitle } from "./title";
import { buildDescription } from "./description";
import { groupPhotos, sortPhotos } from "./grouping";
import { formatBarcodeId, parseBarcodeId } from "./barcode";
import { approvalProblems } from "./validate";
import { suggestedPrice, categoryFor, defaultCondition, SERIES, ITEM_TYPES } from "./catalog";

const size = (raw: string, brand?: string, typeKey?: string) => mapSize({ raw, brand, typeKey });

describe("mapSize: Torrid", () => {
  it.each([
    ["00", "00 (M/L)"],
    ["0", "0 (XL)"],
    ["1", "1 (1X)"],
    ["2", "2 (2X)"],
    ["3", "3 (3X)"],
    ["4", "4 (4X)"],
    ["5", "5 (5X)"],
    ["6", "6 (6X)"],
  ])("Torrid %s prints as %s", (raw, expected) => {
    expect(size(raw, "Torrid")).toEqual({ display: expected, flagged: false });
  });

  it("matches the brand case-insensitively", () => {
    expect(size("2", "TORRID").display).toBe("2 (2X)");
  });

  it("flags a Torrid size outside the table and prints it as on the tag", () => {
    const r = size("7", "Torrid");
    expect(r.display).toBe("7");
    expect(r.flagged).toBe(true);
  });
});

describe("mapSize: other brands", () => {
  it.each([
    ["14", "14 (1X)"],
    ["16", "16 (1X)"],
    ["14/16", "14/16 (1X)"],
    ["18", "18 (2X)"],
    ["20", "20 (2X)"],
    ["18/20", "18/20 (2X)"],
    ["22", "22 (3X)"],
    ["24", "24 (3X)"],
    ["26", "26 (4X)"],
    ["28", "28 (4X)"],
    ["30", "30 (5X)"],
    ["32", "32 (6X)"],
  ])("%s prints as %s", (raw, expected) => {
    expect(size(raw, "Lane Bryant")).toEqual({ display: expected, flagged: false });
  });

  it("applies the same rule when there is no brand", () => {
    expect(size("18", undefined).display).toBe("18 (2X)");
  });

  it.each(["12", "8", "0", "00", "13"])("below 14 (%s) prints as on the tag and is flagged", (raw) => {
    const r = size(raw, "Lane Bryant");
    expect(r.display).toBe(raw);
    expect(r.flagged).toBe(true);
  });

  it("flags sizes that straddle two X codes, like 16/18", () => {
    const r = size("16/18", "Lane Bryant");
    expect(r.display).toBe("16/18");
    expect(r.flagged).toBe(true);
  });

  it("flags numbers not in the table, like 15 or 34", () => {
    expect(size("15").flagged).toBe(true);
    expect(size("34").flagged).toBe(true);
  });

  it.each(["XL", "2X", "3XL", "XXL", "M", "S", "L", "XS", "1X"])("letter size %s is printed as on the tag, not flagged", (raw) => {
    expect(size(raw, "Lane Bryant")).toEqual({ display: raw, flagged: false });
  });

  it("flags unrecognised text and prints it as on the tag", () => {
    const r = size("18W");
    expect(r.display).toBe("18W");
    expect(r.flagged).toBe(true);
  });

  it("flags an empty size", () => {
    expect(size("   ").flagged).toBe(true);
    expect(size("").display).toBe("");
  });
});

describe("mapSize: jeans exception", () => {
  it("never adds an X code to jeans", () => {
    expect(size("18", "Levi's", "jeans")).toEqual({ display: "18", flagged: false });
    expect(size("16", "Lane Bryant", "jeans").display).toBe("16");
  });

  it("applies to Torrid jeans too", () => {
    expect(size("2", "Torrid", "jeans")).toEqual({ display: "2", flagged: false });
    expect(size("00", "Torrid", "jeans").display).toBe("00");
  });

  it("does not apply to pants or skirts, which do get X codes", () => {
    expect(size("18", "Lane Bryant", "pants").display).toBe("18 (2X)");
    expect(size("22", "Lane Bryant", "skirts").display).toBe("22 (3X)");
  });
});

describe("buildTitle", () => {
  it("matches the three spec examples", () => {
    expect(
      buildTitle({ number: "503", isNwt: true, brand: "Torrid", size: "2 (2X)", ptp: 24, descPhrase: "Black Maxi Dress" }).title,
    ).toBe('503 | NWT | TORRID | 2 (2X) PTP 24" | Black Maxi Dress');
    expect(buildTitle({ number: "412", isNwt: false, brand: "Lane Bryant", size: "18/20 (2X)", descPhrase: "Floral Tank Top" }).title).toBe(
      "412 | LANE BRYANT | 18/20 (2X) | Floral Tank Top",
    );
    expect(buildTitle({ number: "601", isNwt: false, brand: "Levi's", size: "18", descPhrase: "Straight Leg Jeans" }).title).toBe(
      "601 | LEVI'S | 18 | Straight Leg Jeans",
    );
  });

  it("drops the NWT section unless NWT, the brand section when there is no brand, and PTP until measured", () => {
    expect(buildTitle({ number: "301", isNwt: false, brand: "  ", size: "XL", descPhrase: "Black Blazer" }).title).toBe("301 | XL | Black Blazer");
    expect(buildTitle({ number: "301", isNwt: false, brand: null, size: "XL", ptp: null, descPhrase: "Black Blazer" }).title).not.toContain("PTP");
  });

  it("puts PTP after the size and keeps decimals", () => {
    expect(buildTitle({ number: "401", isNwt: false, size: "XL", ptp: 22.5, descPhrase: "Red Top" }).title).toBe('401 | XL PTP 22.5" | Red Top');
    expect(buildTitle({ number: "401", isNwt: false, size: "XL", ptp: "22.0", descPhrase: "Red Top" }).title).toBe('401 | XL PTP 22" | Red Top');
  });

  it("keeps the number with a letter suffix and three digits for Ollie's Picks", () => {
    expect(buildTitle({ number: "501A", isNwt: false, size: "XL", descPhrase: "Dress" }).title.startsWith("501A | ")).toBe(true);
    expect(buildTitle({ number: "001", isNwt: false, size: "XL", descPhrase: "Dress" }).title.startsWith("001 | ")).toBe(true);
  });

  it("leaves the brand as typed when uppercase is turned off", () => {
    expect(buildTitle({ number: "412", isNwt: false, brand: "Lane Bryant", size: "XL", descPhrase: "Top", brandUppercase: false }).title).toBe(
      "412 | Lane Bryant | XL | Top",
    );
  });

  it("shortens only the description phrase, from the end, when too long", () => {
    const input = { number: "503", isNwt: true, brand: "Torrid", size: "2 (2X)", ptp: 24, descPhrase: "Black Floral Maxi Dress With Pockets" };
    const full = buildTitle(input);
    const r = buildTitle({ ...input, maxLength: full.title.length - 5 });
    expect(r.shortened).toBe(true);
    expect(r.overLimit).toBe(false);
    expect(r.title.length).toBeLessThanOrEqual(full.title.length - 5);
    expect(r.title.startsWith('503 | NWT | TORRID | 2 (2X) PTP 24" | Black')).toBe(true);
    expect(r.title).not.toContain("Pockets");
  });

  it("never cuts number, NWT, brand, size or PTP, even when nothing fits", () => {
    const r = buildTitle({ number: "503", isNwt: true, brand: "Torrid", size: "2 (2X)", ptp: 24, descPhrase: "Black Maxi Dress", maxLength: 10 });
    expect(r.title).toBe('503 | NWT | TORRID | 2 (2X) PTP 24"');
    expect(r.overLimit).toBe(true);
  });

  it("defaults the limit to 140 characters", () => {
    const long = Array(40).fill("Word").join(" ");
    const r = buildTitle({ number: "401", isNwt: false, size: "XL", descPhrase: long });
    expect(r.title.length).toBeLessThanOrEqual(140);
    expect(r.shortened).toBe(true);
  });
});

describe("buildDescription", () => {
  it("builds the spec example", () => {
    expect(
      buildDescription({
        isNwt: true,
        size: "2 (2X)",
        material: "95% polyester, 5% spandex",
        typeKey: "dresses",
        ptp: 24,
        waist: 20,
        hips: 26,
        length: 30,
        flaws: "stain on left sleeve",
      }),
    ).toBe(
      [
        "Condition: New with tags",
        "Size: 2 (2X)",
        "Material: 95% polyester, 5% spandex",
        "Measurements (inches): PTP 24, Waist 20, Hips 26, Length 30",
        "Flaws: stain on left sleeve",
      ].join("\n"),
    );
  });

  it("omits lines with no data and prints No flaws noted", () => {
    expect(buildDescription({ isNwt: false, size: "XL", typeKey: "tops", noFlaws: true })).toBe("Size: XL\nFlaws: No flaws noted");
  });

  it("shows only the fields a type uses: skirts get waist and length", () => {
    const d = buildDescription({ isNwt: false, size: "XL", typeKey: "skirts", ptp: 20, waist: 18, hips: 30, length: 24, noFlaws: true });
    expect(d).toContain("Measurements (inches): Waist 18, Length 24");
  });

  it("shoes get no measurements", () => {
    expect(buildDescription({ isNwt: false, size: "9", typeKey: "shoes", length: 10, noFlaws: true })).not.toContain("Measurements");
  });

  it("jewelry prints length or ring size", () => {
    expect(buildDescription({ isNwt: false, size: "OS", typeKey: "jewelry", length: 18, noFlaws: true })).toContain("Length 18");
    expect(buildDescription({ isNwt: false, size: "OS", typeKey: "jewelry", ringSize: "7", noFlaws: true })).toContain("Ring size 7");
  });

  it("never invents flaws: with neither typed nor tapped, there is no Flaws line", () => {
    expect(buildDescription({ isNwt: false, size: "XL", typeKey: "tops" })).not.toContain("Flaws");
  });
});

describe("photo order and grouping", () => {
  it("sorts by capture time, then modified time, then filename; missing values last", () => {
    const sorted = sortPhotos([
      { id: "e", fileName: "IMG_10.jpg" },
      { id: "d", fileName: "IMG_2.jpg" },
      { id: "c", capturedAt: "2026-12-01T10:00:00Z", fileName: "b.jpg" },
      { id: "b", capturedAt: "2026-12-01T09:00:00Z", fileName: "z.jpg" },
      { id: "a", capturedAt: "2026-12-01T09:00:00Z", fileModifiedAt: "2026-12-01T08:00:00Z", fileName: "z.jpg" },
    ]);
    expect(sorted.map((p) => p.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  const P = (id: string, sep = false) => ({ id, isSeparator: sep });

  it("groups runs between separator cards, photos before the first card form item 1", () => {
    const groups = groupPhotos([P("1"), P("2"), P("s1", true), P("3"), P("4"), P("5"), P("s2", true), P("6")]);
    expect(groups.map((g) => g.map((p) => p.id))).toEqual([["1", "2"], ["3", "4", "5"], ["6"]]);
  });

  it("ignores repeated cards, leading and trailing cards and empty groups", () => {
    const groups = groupPhotos([P("s0", true), P("s1", true), P("1"), P("s2", true), P("s3", true), P("s4", true), P("2"), P("s5", true)]);
    expect(groups.map((g) => g.map((p) => p.id))).toEqual([["1"], ["2"]]);
  });

  it("returns no groups for only cards or nothing", () => {
    expect(groupPhotos([])).toEqual([]);
    expect(groupPhotos([P("s", true), P("t", true)])).toEqual([]);
  });
});

describe("barcode id", () => {
  it("formats OP plus six digits and round-trips", () => {
    expect(formatBarcodeId(1)).toBe("OP000001");
    expect(formatBarcodeId(123456)).toBe("OP123456");
    expect(parseBarcodeId("OP000042")).toBe(42);
    expect(parseBarcodeId(" op000042\n")).toBe(42);
  });
  it("rejects bad values", () => {
    expect(() => formatBarcodeId(0)).toThrow();
    expect(() => formatBarcodeId(1_000_000)).toThrow();
    expect(parseBarcodeId("OP42")).toBeNull();
    expect(parseBarcodeId("XX000042")).toBeNull();
    expect(parseBarcodeId("OP000000")).toBeNull();
  });
});

describe("catalog", () => {
  it("has ten series with 99 usable numbers each, and never the x00 divider", () => {
    expect(SERIES).toHaveLength(10);
    for (const s of SERIES) {
      expect(s.rangeEnd - s.rangeStart + 1).toBe(99);
      expect(s.rangeStart % 100).not.toBe(0);
    }
  });

  it("suggests prices by type, and none for 100s and 200s", () => {
    expect(suggestedPrice(500, "dresses")).toBe(12);
    expect(suggestedPrice(0, "jackets")).toBe(15);
    expect(suggestedPrice(100, "dresses")).toBeNull();
    expect(suggestedPrice(200, "tops")).toBeNull();
    expect(ITEM_TYPES.every((t) => t.suggestedPrice > 0)).toBe(true);
  });

  it("maps series to Whatnot categories and conditions", () => {
    expect(categoryFor(500, null)?.subCategories[0]).toBe("Women's Contemporary");
    expect(categoryFor(200, null)?.subCategories).toEqual(["Women's True Vintage", "Y2K"]);
    expect(categoryFor(800, null)?.subCategories).toEqual(["Women's Shoes"]);
    expect(categoryFor(900, null)).toBeNull();
    expect(categoryFor(900, "jewelry")?.category).toBe("Jewelry");
    expect(categoryFor(900, "accessory")?.category).toBe("Bags & Accessories");
    expect(defaultCondition("womens_fashion", false)).toBe("Pre-owned - Good");
    expect(defaultCondition("womens_fashion", true)).toBe("New With Tags");
    expect(defaultCondition("jewelry", true)).toBe("New");
    expect(defaultCondition("bags_accessories", false)).toBe("Good");
  });
});

describe("approvalProblems", () => {
  const ok = {
    seriesCode: 500,
    typeKey: "dresses",
    sizeRaw: "2",
    descPhrase: "Black Maxi Dress",
    flaws: null,
    noFlaws: true,
    price: 12,
    condition: "Pre-owned - Good",
    subCategory: "Women's Contemporary",
    accessoryKind: null,
    photoCount: 3,
  };
  it("passes a complete item", () => {
    expect(approvalProblems(ok)).toEqual([]);
  });
  it("requires flaws typed or No flaws tapped", () => {
    expect(approvalProblems({ ...ok, noFlaws: false })).toContain("Type the flaws, or tap “No flaws”.");
    expect(approvalProblems({ ...ok, noFlaws: false, flaws: "small hole" })).toEqual([]);
  });
  it("requires a size and a price (100s and 200s have no suggestion)", () => {
    expect(approvalProblems({ ...ok, sizeRaw: " " }).length).toBe(1);
    expect(approvalProblems({ ...ok, seriesCode: 100, price: null }).length).toBe(1);
  });
  it("requires True Vintage or Y2K for series 200 and jewelry or accessory for 900", () => {
    expect(approvalProblems({ ...ok, seriesCode: 200, subCategory: null })).toContain("Choose True Vintage or Y2K.");
    expect(approvalProblems({ ...ok, seriesCode: 200, subCategory: "Y2K" })).toEqual([]);
    expect(approvalProblems({ ...ok, seriesCode: 900, accessoryKind: null })).toContain("Choose jewelry or accessory.");
  });
  it("rejects a condition from another category's list", () => {
    expect(approvalProblems({ ...ok, condition: "Excellent" }).length).toBe(1);
  });
});
