import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/buckets", () => ({ ensureStandingBucketsSeeded: vi.fn() }));

import { WIPE_ORDER, wipeInventory, countInventory, type WipeDb } from "./wipe";

const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

function fakeDb(calls: string[] = []): WipeDb {
  const db: Record<string, unknown> = {};
  for (const t of WIPE_ORDER) db[t] = { count: async () => 3, deleteMany: async () => (calls.push(t), { count: 2 }) };
  db.$transaction = async (fn: (tx: WipeDb) => Promise<unknown>) => fn(db as unknown as WipeDb);
  return db as unknown as WipeDb;
}

describe("wipe", () => {
  it("covers every legacy model in the schema and no Wn* model (safeguard: new models must be decided)", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const models = [...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]);
    const legacy = models.filter((m) => !m.startsWith("Wn")).map(lower).sort();
    expect([...WIPE_ORDER].sort()).toEqual(legacy);
  });

  it("deletes children before parents", () => {
    const idx = (t: (typeof WIPE_ORDER)[number]) => WIPE_ORDER.indexOf(t);
    expect(idx("saleBundleComponent")).toBeLessThan(idx("sale"));
    expect(idx("sale")).toBeLessThan(idx("raidTrainPull"));
    expect(idx("raidTrainPull")).toBeLessThan(idx("raidTrain"));
    expect(idx("haulSortEntry")).toBeLessThan(idx("categoryBucket"));
    expect(idx("orderLine")).toBeLessThan(idx("categoryBucket"));
    expect(idx("resolvedNeedsWashUnit")).toBeLessThan(idx("needsWashQueueItem"));
    expect(idx("needsWashQueueItem")).toBeLessThan(idx("haul"));
    expect(idx("categoryBucket")).toBe(WIPE_ORDER.length - 1);
  });

  it("deletes every table once, in order, and reports counts", async () => {
    const calls: string[] = [];
    const out = await wipeInventory(fakeDb(calls));
    expect(calls).toEqual([...WIPE_ORDER]);
    expect(Object.values(out).every((n) => n === 2)).toBe(true);
  });

  it("counting changes nothing", async () => {
    const calls: string[] = [];
    const out = await countInventory(fakeDb(calls));
    expect(calls).toEqual([]);
    expect(out.sale).toBe(3);
  });
});
