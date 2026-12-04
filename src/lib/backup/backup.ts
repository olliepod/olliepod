import { gzipSync } from "node:zlib";

// Nightly backup (spec Phase 3 section 6): every table of the database as one gzip-compressed file of JSON lines in
// B2, kept 14 days. Pure helpers live here so they can be tested; the database and B2 calls are in server.ts.
//
// File format (one JSON object per line): {"table":"WnItem","row":{...}}. Rows come from Postgres `to_jsonb`, so every
// column is present with its Postgres type rendered as JSON (dates as ISO text, decimals as numbers). To restore, insert
// each row back into its table with `jsonb_populate_record`.

export const BACKUP_PREFIX = "backups/";
export const BACKUP_KEEP_DAYS = 14;

const SAFE_TABLE = /^[A-Za-z0-9_]+$/;

export interface BackupDb {
  /** Names of the tables in the public schema. */
  tables(): Promise<string[]>;
  /** Every row of one table as plain objects. */
  rows(table: string): Promise<Record<string, unknown>[]>;
}

export async function dumpToGzip(db: BackupDb): Promise<{ data: Buffer; tables: number; rows: number }> {
  const lines: string[] = [];
  let tables = 0;
  let rows = 0;
  for (const table of (await db.tables()).sort()) {
    if (!SAFE_TABLE.test(table)) throw new Error(`Refusing to back up a table with an odd name: ${table}`);
    tables++;
    for (const row of await db.rows(table)) {
      lines.push(JSON.stringify({ table, row }));
      rows++;
    }
  }
  return { data: gzipSync(Buffer.from(lines.join("\n") + "\n", "utf8")), tables, rows };
}

/** `backups/olliepod-2026-12-04.ndjson.gz` (the day in UTC). */
export function backupKey(now: Date): string {
  return `${BACKUP_PREFIX}olliepod-${now.toISOString().slice(0, 10)}.ndjson.gz`;
}

/** The date a backup file was made, from its name; null for any other file (which is never deleted). */
export function backupDate(key: string): Date | null {
  const m = key.match(/^backups\/olliepod-(\d{4}-\d{2}-\d{2})\.ndjson\.gz$/);
  if (!m) return null;
  const d = new Date(`${m[1]}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Backups older than `keepDays` days. Files that are not backups are never listed. The newest backup is never listed. */
export function backupsToDelete(keys: string[], now: Date, keepDays = BACKUP_KEEP_DAYS): string[] {
  const dated = keys.map((k) => ({ k, d: backupDate(k) })).filter((x): x is { k: string; d: Date } => x.d != null);
  if (dated.length === 0) return [];
  const newest = dated.reduce((a, b) => (b.d > a.d ? b : a)).k;
  const cutoff = now.getTime() - keepDays * 24 * 60 * 60 * 1000;
  return dated.filter((x) => x.d.getTime() < cutoff && x.k !== newest).map((x) => x.k);
}
