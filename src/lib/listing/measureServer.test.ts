import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("./server", () => ({ getSettings: vi.fn() }));

const entries = [{ item_number: "503", ptp: 24, waist: null, hips: null, length: 30, ring_size: null, unparsed_text: null }];

describe("parseMeasurementText", () => {
  it("sends the notes with the chosen model and returns the entries", async () => {
    const { parseMeasurementText } = await import("./measureServer");
    const parse = vi.fn().mockResolvedValue({ parsed_output: { entries }, stop_reason: "end_turn" });
    const out = await parseMeasurementText("five oh three PTP twenty four length thirty", "claude-haiku-5-5", { messages: { parse } });
    expect(out).toEqual(entries);
    const args = parse.mock.calls[0][0];
    expect(args.model).toBe("claude-haiku-5-5");
    expect(args.messages[0].content).toBe("five oh three PTP twenty four length thirty");
    expect(args.system).toContain("five oh three");
    expect(args.temperature).toBeUndefined();
  });

  it("truncates very long notes instead of sending them all", async () => {
    const { parseMeasurementText } = await import("./measureServer");
    const parse = vi.fn().mockResolvedValue({ parsed_output: { entries: [] }, stop_reason: "end_turn" });
    await parseMeasurementText("x".repeat(20000), "m", { messages: { parse } });
    expect(parse.mock.calls[0][0].messages[0].content.length).toBe(8000);
  });

  it.each([
    ["refusal", "declined"],
    ["max_tokens", "too long"],
  ])("explains a %s", async (stop, word) => {
    const { parseMeasurementText } = await import("./measureServer");
    const parse = vi.fn().mockResolvedValue({ parsed_output: null, stop_reason: stop });
    await expect(parseMeasurementText("503 PTP 24", "m", { messages: { parse } })).rejects.toThrow(word);
  });
});
