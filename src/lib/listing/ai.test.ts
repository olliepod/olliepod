import { describe, expect, it, vi } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { AiReadingSchema, planApply, type AiReading } from "./aiSchema";

// ai.ts imports "server-only" and Prisma; the call path is tested through a stub of those modules.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/storage", () => ({ readListingPhoto: vi.fn() }));
vi.mock("./server", () => ({ getSettings: vi.fn() }));

const reading = (over: Partial<AiReading> = {}): AiReading => ({
  item_type: "dresses",
  color: "Black",
  brand: "Torrid",
  size: "2",
  material: "95% polyester, 5% spandex",
  size_tag_photo: 3,
  material_tag_photo: 4,
  cover_photo: 2,
  description_phrase: "Black Maxi Dress",
  confidence: { item_type: 0.9, color: 0.9, brand: 0.8, size: 0.95, material: 0.9, description_phrase: 0.9 },
  ...over,
});

const empty = { brand: null, sizeRaw: null, material: null, color: null, descPhrase: null };
const photos = [1, 2, 3, 4].map((n) => ({ id: `p${n}`, kind: "DETAIL" }));

describe("AiReadingSchema", () => {
  it("accepts a full reading and an all-null reading", () => {
    expect(AiReadingSchema.safeParse(reading()).success).toBe(true);
    const nothing = reading({ item_type: null, color: null, brand: null, size: null, material: null, size_tag_photo: null, material_tag_photo: null, cover_photo: null, description_phrase: null });
    expect(AiReadingSchema.safeParse(nothing).success).toBe(true);
  });
  it("rejects an item type that is not in the catalog", () => {
    expect(AiReadingSchema.safeParse(reading({ item_type: "hats" })).success).toBe(false);
  });
  it("converts to a JSON schema the API structured-output format can take", () => {
    const fmt = zodOutputFormat(AiReadingSchema) as unknown as { type: string; schema: { properties: Record<string, unknown>; required: string[] } };
    expect(fmt.type).toBe("json_schema");
    expect(Object.keys(fmt.schema.properties)).toContain("size");
    expect(fmt.schema.required).toContain("size");
  });
});

describe("planApply", () => {
  it("fills empty fields from the reading", () => {
    const plan = planApply(empty, photos, reading());
    expect(plan.fields).toEqual({ brand: "Torrid", sizeRaw: "2", material: "95% polyester, 5% spandex", color: "Black", descPhrase: "Black Maxi Dress" });
  });

  it("never overwrites a value Ollie already typed", () => {
    const plan = planApply({ ...empty, sizeRaw: "18/20", brand: "Lane Bryant" }, photos, reading());
    expect(plan.fields.sizeRaw).toBeUndefined();
    expect(plan.fields.brand).toBeUndefined();
    expect(plan.fields.color).toBe("Black");
  });

  it("leaves a field empty when the AI returned null or blank, so nothing is invented", () => {
    const plan = planApply(empty, photos, reading({ size: null, brand: "   ", material: null }));
    expect(plan.fields.sizeRaw).toBeUndefined();
    expect(plan.fields.brand).toBeUndefined();
    expect(plan.fields.material).toBeUndefined();
  });

  it("marks tag photos and puts the cover photo first", () => {
    const plan = planApply(empty, photos, reading());
    expect(plan.kinds).toEqual({ p1: "DETAIL", p2: "COVER", p3: "SIZE_TAG", p4: "MATERIAL_TAG" });
    expect(plan.order).toEqual(["p2", "p1", "p3", "p4"]);
  });

  it("ignores photo numbers outside the item's photos", () => {
    const plan = planApply(empty, photos, reading({ size_tag_photo: 9, material_tag_photo: 0, cover_photo: -1 }));
    expect(Object.values(plan.kinds).filter((k) => k === "SIZE_TAG" || k === "MATERIAL_TAG")).toHaveLength(0);
    expect(plan.kinds.p1).toBe("COVER"); // falls back to the first photo
    expect(plan.order).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("lets the cover photo also be a tag photo; the cover wins", () => {
    const plan = planApply(empty, photos, reading({ cover_photo: 3, size_tag_photo: 3 }));
    expect(plan.kinds.p3).toBe("COVER");
  });

  it("never touches separator photos", () => {
    const plan = planApply(empty, [{ id: "s", kind: "SEPARATOR" }, ...photos], reading());
    expect(plan.kinds.s).toBeUndefined();
  });
});

describe("readPhotos", () => {
  it("sends numbered images and returns the parsed reading", async () => {
    const { readPhotos } = await import("./ai");
    const parse = vi.fn().mockResolvedValue({ parsed_output: reading(), stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } });
    const out = await readPhotos({ model: "claude-haiku-5-5", photos: [{ data: Buffer.from("a") }, { data: Buffer.from("b") }] }, { messages: { parse } });
    expect(out.reading.brand).toBe("Torrid");
    const args = parse.mock.calls[0][0];
    expect(args.model).toBe("claude-haiku-5-5");
    const texts = args.messages[0].content.filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text);
    expect(texts.slice(0, 2)).toEqual(["Photo 1:", "Photo 2:"]);
    expect(args.messages[0].content.filter((b: { type: string }) => b.type === "image")).toHaveLength(2);
    expect(args.temperature).toBeUndefined(); // sampling params are rejected by current models
  });

  it.each([
    ["refusal", "declined"],
    ["max_tokens", "cut off"],
  ])("reports a %s plainly", async (stop, word) => {
    const { readPhotos } = await import("./ai");
    const parse = vi.fn().mockResolvedValue({ parsed_output: null, stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } });
    await expect(readPhotos({ model: "m", photos: [{ data: Buffer.from("a") }] }, { messages: { parse } })).rejects.toThrow(word);
  });

  it("reports unparseable output", async () => {
    const { readPhotos } = await import("./ai");
    const parse = vi.fn().mockResolvedValue({ parsed_output: null, stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });
    await expect(readPhotos({ model: "m", photos: [{ data: Buffer.from("a") }] }, { messages: { parse } })).rejects.toThrow("understood");
  });
});
