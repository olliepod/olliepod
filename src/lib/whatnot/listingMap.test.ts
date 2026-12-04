import { describe, expect, it } from "vitest";
import {
  MappingError,
  apiCondition,
  buildAttributes,
  buildCreateBody,
  buildUpdateBody,
  buildVariantPatch,
  colorValue,
  isWhatnotHostedImage,
  pushProblems,
  resolveCategory,
  shoeSizeValue,
  showsBody,
  sizeAttrValue,
  type PushableItem,
} from "./listingMap";

const dress: PushableItem = {
  barcodeId: "OP000007",
  displayNumber: "503",
  title: "503 | TORRID | 2 (2X) PTP 24\" | Black Maxi Dress",
  description: "Size: 2 (2X)\nFlaws: No flaws noted",
  seriesCode: 500,
  accessoryKind: null,
  subCategory: "Women's Contemporary",
  typeKey: "dresses",
  brand: "Torrid",
  color: "black",
  sizeRaw: "2",
  sizeDisplay: "2 (2X)",
  condition: "Pre-owned - Good",
  price: 12,
};

describe("categories", () => {
  it("maps the spec's defaults to Whatnot category ids", () => {
    expect(resolveCategory(dress)).toMatchObject({ id: "146", family: "womens_fashion" });
    expect(resolveCategory({ ...dress, seriesCode: 200, subCategory: "Women's True Vintage" }).id).toBe("659");
    expect(resolveCategory({ ...dress, seriesCode: 200, subCategory: "Y2K" }).id).toBe("658");
    expect(resolveCategory({ ...dress, seriesCode: 800, subCategory: null }).id).toBe("1842");
    expect(resolveCategory({ ...dress, seriesCode: 900, accessoryKind: "jewelry", subCategory: null }).id).toBe("398");
    expect(resolveCategory({ ...dress, seriesCode: 900, accessoryKind: "accessory", subCategory: null }).id).toBe("240");
    expect(resolveCategory({ ...dress, seriesCode: 900, accessoryKind: "accessory", subCategory: "Midrange & Fashion Bags" }).id).toBe("267");
    expect(resolveCategory({ ...dress, seriesCode: 900, accessoryKind: "accessory", subCategory: "Sunglasses & Eyewear" }).id).toBe("2149");
  });

  it("refuses to guess: vintage without a choice, series 900 without jewelry/accessory, no series", () => {
    expect(() => resolveCategory({ ...dress, seriesCode: 200, subCategory: null })).toThrow(/True Vintage or Y2K/);
    expect(() => resolveCategory({ ...dress, seriesCode: 900, accessoryKind: null })).toThrow(/jewelry or accessory/);
    expect(() => resolveCategory({ ...dress, seriesCode: null })).toThrow(MappingError);
  });

  it("ignores a stored sub-category that does not belong to the series", () => {
    expect(resolveCategory({ ...dress, subCategory: "Y2K" }).id).toBe("146");
  });
});

describe("condition words", () => {
  it("translates the spec's CSV words to what the API accepts", () => {
    expect(apiCondition("146", "Pre-owned - Good")).toBe("Pre-owned - Good");
    expect(apiCondition("146", "Fair")).toBe("Pre-owned - Fair");
    expect(apiCondition("146", "Damaged")).toBe("Pre-owned - Damaged");
    expect(apiCondition("146", "New With Tags")).toBe("New With Tags");
    expect(apiCondition("146", "New without Tags")).toBe("New without Tags");
    expect(apiCondition("398", "New")).toBe("New");
    expect(apiCondition("398", "New with defects")).toBe("New with defects");
    expect(apiCondition("240", "Good")).toBe("Good");
    expect(apiCondition("240", "Very Good")).toBe("Very Good");
    // Sunglasses use "Pre-owned - ..." words where the other accessory categories do not.
    expect(apiCondition("2149", "Good")).toBe("Pre-owned - Good");
    expect(apiCondition("2149", "Excellent")).toBe("Pre-owned - Excellent");
  });

  it("rejects a word the category does not take", () => {
    expect(() => apiCondition("146", "Mint")).toThrow(/not a condition/);
    expect(() => apiCondition("398", "New With Tags")).toThrow(/not a condition/);
    expect(() => apiCondition("999", "Good")).toThrow(/Unknown category/);
  });
});

describe("attributes", () => {
  it("women's fashion: condition, brand, size, colour and type", () => {
    expect(buildAttributes("146", { typeKey: "dresses", brand: "Torrid", color: "black", sizeRaw: "2", sizeDisplay: "2 (2X)", condition: "Pre-owned - Good" })).toEqual([
      { id: "73", value: "Pre-owned - Good" },
      { id: "80", value: "Torrid" },
      { id: "74", value: "2X" },
      { id: "972", value: "Black" },
      { id: "75", value: "Dresses" },
    ]);
  });

  it("vintage uses its own Type attribute", () => {
    const attrs = buildAttributes("659", { typeKey: "sweaters", brand: null, color: null, sizeRaw: "XL", sizeDisplay: "XL", condition: "Pre-owned - Good" });
    expect(attrs).toEqual([
      { id: "73", value: "Pre-owned - Good" },
      { id: "74", value: "XL" },
      { id: "96824", value: "Sweaters & Knits" },
    ]);
  });

  it("jewelry and accessories send only what their category has", () => {
    expect(buildAttributes("398", { typeKey: "jewelry", brand: "Kate Spade", color: "Gold", sizeRaw: null, sizeDisplay: null, condition: "New" })).toEqual([{ id: "11639", value: "New" }]);
    expect(buildAttributes("240", { typeKey: "accessories", brand: "X", color: "Red", sizeRaw: null, sizeDisplay: null, condition: "Good" })).toEqual([{ id: "49268", value: "Good" }]);
    expect(buildAttributes("267", { typeKey: "accessories", brand: "Coach", color: null, sizeRaw: null, sizeDisplay: null, condition: "Very Good" })).toEqual([
      { id: "559", value: "Very Good" },
      { id: "560", value: "Coach" },
    ]);
  });

  it("shoes use the women's shoe size attribute with a W", () => {
    const attrs = buildAttributes("1842", { typeKey: "shoes", brand: "Nike", color: "White", sizeRaw: "8.5", sizeDisplay: "8.5", condition: "Pre-owned - Good" });
    expect(attrs).toContainEqual({ id: "39982", value: "8.5W" });
    expect(attrs.find((a) => a.id === "74")).toBeUndefined();
  });

  it("size, shoe size and colour helpers", () => {
    expect(sizeAttrValue("2 (2X)")).toBe("2X");
    expect(sizeAttrValue("00 (M/L)")).toBe("M/L");
    expect(sizeAttrValue("18/20 (2X)")).toBe("2X");
    expect(sizeAttrValue("XL")).toBe("XL");
    expect(sizeAttrValue("18")).toBe("18");
    expect(sizeAttrValue(" ")).toBeNull();
    expect(shoeSizeValue("8")).toBe("8W");
    expect(shoeSizeValue("10.5")).toBe("10.5W");
    expect(shoeSizeValue("8W")).toBe("8W");
    expect(shoeSizeValue("EU 38")).toBe("EU 38");
    expect(colorValue("rose gold")).toBe("Rose Gold");
    expect(colorValue("sage green")).toBe("Sage Green"); // not one of Whatnot's words; custom values are allowed
    expect(colorValue(null)).toBeNull();
  });
});

describe("request bodies", () => {
  it("create: spec title, REDUCED profile id, barcode ID as external_id, not hazardous, cover first", () => {
    const body = buildCreateBody(dress, [{ url: "https://x/cover.jpg", alt: "Catalog cover" }, { url: "https://x/2.jpg", alt: "Photo" }], "3726209");
    expect(body).toMatchObject({
      title: dress.title,
      description: dress.description,
      external_id: "OP000007",
      category: { id: "146" },
      dimension_profile: { id: "3726209" },
      hazardous_material: "not_hazardous",
    });
    expect(body.media.map((m) => m.url)).toEqual(["https://x/cover.jpg", "https://x/2.jpg"]);
    // POST /products has no variant, price, quantity, sku or cost fields (Phase 0).
    expect(Object.keys(body).sort()).toEqual(["attributes", "category", "description", "dimension_profile", "external_id", "hazardous_material", "media", "title"]);
  });

  it("update has no media, so a second push never duplicates photos", () => {
    expect(buildUpdateBody(dress, "3726209")).not.toHaveProperty("media");
  });

  it("variant: item number in sku, barcode ID in external_id, whole-dollar price as a string", () => {
    expect(buildVariantPatch("v1", { displayNumber: "503", barcodeId: "OP000007", price: 12 })).toEqual({
      variants: [{ id: "v1", sku: "503", external_id: "OP000007", price: { amount: "12.00", currency: "USD" } }],
    });
  });

  it("shows: ADD or REMOVE one to 25 shows", () => {
    expect(showsBody("ADD", ["a"])).toEqual({ shows: { strategy: "ADD", show_ids: ["a"] } });
    expect(() => showsBody("ADD", [])).toThrow();
    expect(() => showsBody("ADD", Array.from({ length: 26 }, (_, i) => String(i)))).toThrow();
  });
});

describe("pushProblems", () => {
  it("is empty for a complete item", () => {
    expect(pushProblems(dress, true)).toEqual([]);
  });

  it("names everything that is missing, in plain words", () => {
    const p = pushProblems({ ...dress, barcodeId: null, displayNumber: null, price: null, condition: null }, false);
    expect(p).toEqual(expect.arrayContaining([expect.stringMatching(/no number/), expect.stringMatching(/no price/), expect.stringMatching(/cover photo/), expect.stringMatching(/no condition/)]));
  });

  it("flags a condition the category does not accept", () => {
    expect(pushProblems({ ...dress, seriesCode: 900, accessoryKind: "jewelry", subCategory: null, condition: "New With Tags" }, true)[0]).toMatch(/not a condition/);
  });
});

describe("isWhatnotHostedImage", () => {
  it("accepts Whatnot's own hosts only", () => {
    expect(isWhatnotHostedImage("https://images.whatnot.com/a.jpg")).toBe(true);
    expect(isWhatnotHostedImage("https://s3.us-west-004.backblazeb2.com/a.jpg")).toBe(false);
    expect(isWhatnotHostedImage("https://evilwhatnot.com/a.jpg")).toBe(false);
    expect(isWhatnotHostedImage("not a url")).toBe(false);
    expect(isWhatnotHostedImage(null)).toBe(false);
  });
});
