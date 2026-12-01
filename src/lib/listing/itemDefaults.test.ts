import { describe, expect, it } from "vitest";
import { changeAccessoryKind, changeNwt, changeSeries, changeType, changeVintageKind, type CardState } from "./itemDefaults";

const blank: CardState = { seriesCode: null, typeKey: null, isNwt: false, accessoryKind: null, vintageKind: null, subCategory: null, condition: null, price: null };

describe("series and type defaults", () => {
  it("series 500 + dresses suggests $12, Pre-owned - Good, Contemporary", () => {
    const s = changeType(changeSeries(blank, 500), "dresses");
    expect(s).toMatchObject({ seriesCode: 500, typeKey: "dresses", price: 12, condition: "Pre-owned - Good", subCategory: "Women's Contemporary", isNwt: false });
  });

  it("series 100 turns NWT on, sets New With Tags, and suggests no price", () => {
    const s = changeType(changeSeries(blank, 100), "dresses");
    expect(s).toMatchObject({ isNwt: true, condition: "New With Tags", price: null });
  });

  it("switching away from 100 turns NWT off and puts the condition back", () => {
    const s = changeSeries(changeType(changeSeries(blank, 100), "dresses"), 500);
    expect(s).toMatchObject({ isNwt: false, condition: "Pre-owned - Good", price: 12 });
  });

  it("keeps a price Ollie typed when the series or type changes", () => {
    let s = changeType(changeSeries(blank, 500), "dresses");
    s = { ...s, price: 20 };
    s = changeType(s, "tops");
    expect(s.price).toBe(20);
    expect(changeSeries(s, 400).price).toBe(20);
  });

  it("follows the suggestion again while the price is still the suggestion", () => {
    let s = changeType(changeSeries(blank, 500), "dresses");
    s = changeType(s, "jackets");
    expect(s.price).toBe(15);
  });

  it("keeps a special condition Ollie picked", () => {
    let s = changeType(changeSeries(blank, 500), "dresses");
    s = { ...s, condition: "Pre-owned - Excellent" };
    expect(changeSeries(s, 400).condition).toBe("Pre-owned - Excellent");
    expect(changeNwt(s, true).condition).toBe("Pre-owned - Excellent");
  });

  it("Ollie's Picks follow their type for price", () => {
    expect(changeType(changeSeries(blank, 0), "jackets").price).toBe(15);
  });
});

describe("series 200, 800, 900", () => {
  it("series 200 needs a vintage choice before it has a sub-category", () => {
    let s = changeSeries(blank, 200);
    expect(s.subCategory).toBeNull();
    s = changeVintageKind(s, "y2k");
    expect(s.subCategory).toBe("Y2K");
    s = changeVintageKind(s, "true_vintage");
    expect(s.subCategory).toBe("Women's True Vintage");
  });

  it("series 800 is Women's Shoes", () => {
    expect(changeSeries(blank, 800).subCategory).toBe("Women's Shoes");
  });

  it("series 900 has no category until jewelry or accessory is chosen", () => {
    const s = changeSeries(blank, 900);
    expect(s).toMatchObject({ subCategory: null, condition: null });
  });

  it("jewelry uses Jewelry conditions and Contemporary Costume", () => {
    let s = changeAccessoryKind(changeSeries(blank, 900), "jewelry");
    expect(s).toMatchObject({ subCategory: "Contemporary Costume", condition: "Pre-owned - Good" });
    s = changeNwt(s, true);
    expect(s.condition).toBe("New");
  });

  it("accessories use Bags & Accessories conditions", () => {
    let s = changeAccessoryKind(changeSeries(blank, 900), "accessory");
    expect(s).toMatchObject({ subCategory: "Other Accessories", condition: "Good" });
    s = changeNwt(s, true);
    expect(s.condition).toBe("New With Tags");
  });

  it("picking the jewelry type in series 900 answers the jewelry question", () => {
    expect(changeType(changeSeries(blank, 900), "jewelry")).toMatchObject({ accessoryKind: "jewelry", condition: "Pre-owned - Good", price: 12 });
    expect(changeType(changeSeries(blank, 900), "accessories")).toMatchObject({ accessoryKind: "accessory", condition: "Good", price: 8 });
  });

  it("leaving series 900 clears the accessory kind", () => {
    const s = changeSeries(changeAccessoryKind(changeSeries(blank, 900), "jewelry"), 500);
    expect(s.accessoryKind).toBeNull();
    expect(s.condition).toBe("Pre-owned - Good");
  });
});
