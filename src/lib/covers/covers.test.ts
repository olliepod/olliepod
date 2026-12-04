import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { CANDIDATES, MAX_REFERENCE_PHOTOS, buildInput, candidateByKey, upgradeFor } from "./candidates";
import { DEFAULT_PROMPT_V1 } from "./defaultPrompt";
import { buildCoverPrompt } from "./prompt";
import { pickSampleItems, type PickableItem } from "./autopick";
import { canDeleteGenerated, canDeleteOriginals } from "./retention";
import { CREAM, coverColorDeltaE, colorVerdict, rgbToLab } from "./color";

describe("Ollie's prompt", () => {
  it("version 1 is her prompt word for word (docs/catalog/ollie-catalog-prompt-v1.md)", () => {
    expect(DEFAULT_PROMPT_V1).toBe(readFileSync("docs/catalog/ollie-catalog-prompt-v1.md", "utf8").trimEnd());
    expect(DEFAULT_PROMPT_V1).toContain("#F5F0E8");
    expect(DEFAULT_PROMPT_V1).toContain("plus-size ghost mannequin");
  });

  it("adds a short note about the item after her prompt, without the brand", () => {
    const p = buildCoverPrompt(DEFAULT_PROMPT_V1, { typeKey: "dresses", sizeDisplay: "2 (2X)", isNwt: true });
    expect(p.startsWith(DEFAULT_PROMPT_V1)).toBe(true);
    expect(p).toContain("THIS ITEM\nGarment type: Dresses.\nTagged size: 2 (2X).");
    expect(p).toContain("keep any hang tags");
    expect(p).not.toMatch(/brand/i);
    expect(buildCoverPrompt("x", { typeKey: null, sizeDisplay: null, isNwt: false })).toBe(
      "x\n\nTHIS ITEM\nThe first reference photo shows the whole garment; the others show details and labels of the same garment.",
    );
  });
});

describe("bake-off candidates", () => {
  it("has at least three different makers and unique keys", () => {
    expect(new Set(CANDIDATES.map((c) => c.key)).size).toBe(CANDIDATES.length);
    expect(new Set(CANDIDATES.map((c) => c.maker)).size).toBeGreaterThanOrEqual(3);
  });

  it("keeps every candidate under 10 cents a cover (Ollie: 10 cents is too much)", () => {
    for (const c of CANDIDATES) expect(c.estCostUsd).toBeLessThan(0.1);
  });

  it("builds the request: model settings, prompt, reference photos, one image, square", () => {
    const c = candidateByKey("nano-banana-2")!;
    expect(buildInput(c, "P", ["https://a/1.jpg", "https://a/2.jpg"])).toEqual({ aspect_ratio: "1:1", resolution: "1K", output_format: "jpeg", prompt: "P", image_urls: ["https://a/1.jpg", "https://a/2.jpg"], num_images: 1 });
    for (const cand of CANDIDATES) {
      const input = buildInput(cand, "P", ["u"]);
      const square = input.aspect_ratio === "1:1" || input.image_size === "square_hd" || JSON.stringify(input.image_size) === '{"width":2048,"height":2048}';
      expect(square, cand.key).toBe(true);
    }
    expect(() => buildInput(c, "P", [])).toThrow("at least one reference photo");
    expect(MAX_REFERENCE_PHOTOS).toBe(3);
  });
});

describe("regenerate at medium (decision 2026-12-04)", () => {
  it("steps GPT Image 2 low up to medium on the same endpoint, and offers nothing for other models", () => {
    const low = candidateByKey("gpt-image-2-low")!;
    const up = upgradeFor("gpt-image-2-low")!;
    expect(up.candidate.key).toBe("gpt-image-2-medium");
    expect(up.button).toBe("Regenerate at medium");
    expect(up.candidate.endpointId).toBe(low.endpointId);
    expect(up.candidate.estCostUsd).toBeGreaterThan(low.estCostUsd);
    for (const c of CANDIDATES.filter((x) => x.key !== "gpt-image-2-low")) expect(upgradeFor(c.key), c.key).toBeNull();
    expect(upgradeFor(null)).toBeNull();
    expect(upgradeFor("no-such-model")).toBeNull();
  });

  it("GPT Image 2 estimates add up to what Ollie's bake-off really cost: $0.52 for 5 medium + 5 low", () => {
    const total = 5 * (candidateByKey("gpt-image-2-medium")!.estCostUsd + candidateByKey("gpt-image-2-low")!.estCostUsd);
    expect(total).toBeCloseTo(0.52, 3);
  });
});

describe("pickSampleItems", () => {
  const item = (id: string, typeKey: string, color: string, descPhrase: string): PickableItem => ({ id, typeKey, color, descPhrase, material: null });
  const batch = [
    item("a", "tops", "Red", "Red Tee"),
    item("b", "tops", "Red", "Red Tank"),
    item("c", "dresses", "Green", "Green Floral Tiered Dress"),
    item("d", "jeans", "Grey", "Grey Cutoff Shorts"),
    item("e", "sweaters", "Black", "Black Cardigan"),
    item("f", "tops", "Cream", "Cream Boucle Lace-Up Top"),
    item("g", "skirts", "Blue", "Blue Skirt"),
  ];

  it("picks the hard cases first: a print, hardware or distressing, very dark, very light", () => {
    const p = pickSampleItems(batch);
    expect(p.map((x) => [x.item.id, x.reason])).toEqual([
      ["c", "busy print"],
      ["d", "hardware or distressing"],
      ["e", "very dark"],
      ["f", "very light"],
      ["g", "another garment type"], // the cream top already covers tops, so the skirt is new
    ]);
  });

  it("fills up from whatever is left when the batch is plain, and never repeats an item", () => {
    const plain = [item("1", "tops", "Red", "Red Tee"), item("2", "tops", "Red", "Red Tank"), item("3", "tops", "Blue", "Blue Tee")];
    expect(pickSampleItems(plain).map((x) => x.item.id)).toEqual(["1", "2", "3"]);
    expect(pickSampleItems([])).toEqual([]);
  });
});

describe("deleting photos (spec Phase 6 section 5)", () => {
  it("blocks deleting originals unless the item is pushed AND Whatnot's copy is verified", () => {
    expect(canDeleteOriginals({ pushed: false, whatnotCopyVerified: false }).ok).toBe(false);
    expect(canDeleteOriginals({ pushed: true, whatnotCopyVerified: false })).toEqual({ ok: false, reason: "Whatnot's own copy of the photo has not been verified." });
    expect(canDeleteOriginals({ pushed: false, whatnotCopyVerified: true })).toEqual({ ok: false, reason: "The item is not on Whatnot yet." });
    expect(canDeleteOriginals({ pushed: true, whatnotCopyVerified: true })).toEqual({ ok: true });
  });

  it("keeps a generated cover until 30 days after the sale", () => {
    const sold = new Date("2026-12-01T00:00:00Z");
    expect(canDeleteGenerated(null)).toBe(false);
    expect(canDeleteGenerated(sold, new Date("2026-12-30T23:59:00Z"))).toBe(false);
    expect(canDeleteGenerated(sold, new Date("2026-12-31T00:00:00Z"))).toBe(true);
  });
});

describe("rough colour check", () => {
  const solid = (w: number, h: number, c: { r: number; g: number; b: number }) => sharp({ create: { width: w, height: h, channels: 3, background: c } });
  /** A "garment" of colour g in the middle of a background. */
  const photo = async (bg: { r: number; g: number; b: number }, g: { r: number; g: number; b: number }) =>
    solid(400, 400, bg)
      .composite([{ input: await solid(240, 300, g).png().toBuffer(), left: 80, top: 50 }])
      .jpeg()
      .toBuffer();

  const sage = { r: 0x7d, g: 0x8a, b: 0x6e };

  it("converts sRGB to Lab correctly (white and black)", () => {
    const [L, a, b] = rgbToLab(255, 255, 255);
    expect(L).toBeCloseTo(100, 1);
    expect(Math.abs(a) + Math.abs(b)).toBeLessThan(0.5);
    expect(rgbToLab(0, 0, 0)[0]).toBeCloseTo(0, 5);
  });

  it("says close when the garment kept its colour on the cream background", async () => {
    const original = await photo({ r: 0xb0, g: 0xa0, b: 0x90 }, sage); // photographed on a bed
    const cover = await photo(CREAM, sage);
    const d = await coverColorDeltaE(original, cover);
    expect(d).not.toBeNull();
    expect(colorVerdict(d)).toBe("close");
  });

  it("says shifted when the generated garment came back another colour", async () => {
    const original = await photo({ r: 0xb0, g: 0xa0, b: 0x90 }, sage);
    const cover = await photo(CREAM, { r: 0x3a, g: 0x5a, b: 0x9e }); // blue instead of sage
    expect(colorVerdict(await coverColorDeltaE(original, cover))).toBe("shifted");
  });

  it("says unknown when there is nothing to compare", () => {
    expect(colorVerdict(null)).toBe("unknown");
  });
});
