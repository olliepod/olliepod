import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { backupDate, backupKey, backupsToDelete, dumpToGzip } from "./backup";

describe("backup file", () => {
  it("writes every table's rows as one JSON object per line, gzip-compressed", async () => {
    const db = {
      tables: async () => ["WnItem", "Sale"],
      rows: async (t: string) => (t === "Sale" ? [{ id: 1, amount: 12.5 }] : [{ id: "a", at: "2026-12-04T00:00:00" }, { id: "b", at: null }]),
    };
    const { data, tables, rows } = await dumpToGzip(db);
    expect([tables, rows]).toEqual([2, 3]);
    const lines = gunzipSync(data).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toEqual([
      { table: "Sale", row: { id: 1, amount: 12.5 } },
      { table: "WnItem", row: { id: "a", at: "2026-12-04T00:00:00" } },
      { table: "WnItem", row: { id: "b", at: null } },
    ]);
  });

  it("refuses a table name that is not plain letters, digits and underscores", async () => {
    await expect(dumpToGzip({ tables: async () => ['x"; DROP TABLE y; --'], rows: async () => [] })).rejects.toThrow(/odd name/);
  });
});

describe("retention: 14 days", () => {
  const now = new Date("2026-12-20T08:00:00Z");
  const key = (d: string) => `backups/olliepod-${d}.ndjson.gz`;

  it("names a backup by its UTC day and reads the day back", () => {
    expect(backupKey(new Date("2026-12-04T23:59:00Z"))).toBe(key("2026-12-04"));
    expect(backupDate(key("2026-12-04"))?.toISOString()).toBe("2026-12-04T00:00:00.000Z");
    expect(backupDate("backups/notes.txt")).toBeNull();
    expect(backupDate("listing/x.jpg")).toBeNull();
  });

  it("deletes only backups older than 14 days", () => {
    const keys = [key("2026-12-20"), key("2026-12-07"), key("2026-12-06"), key("2026-12-05"), key("2026-11-01")];
    // Dec 7 to Dec 20 is 14 daily files; Dec 6 (dated 00:00) is already more than 14 days old at 08:00 on Dec 20.
    expect(backupsToDelete(keys, now)).toEqual([key("2026-12-06"), key("2026-12-05"), key("2026-11-01")]);
  });

  it("never deletes other files, and never the newest backup even if everything is old", () => {
    expect(backupsToDelete(["listing/a.jpg", "backups/readme.txt", "receipts/x.png"], now)).toEqual([]);
    expect(backupsToDelete([key("2026-10-01"), key("2026-10-02")], now)).toEqual([key("2026-10-01")]);
    expect(backupsToDelete([], now)).toEqual([]);
  });
});
