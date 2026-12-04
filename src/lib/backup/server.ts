import "server-only";
import { prisma } from "@/lib/prisma";
import { deleteListingObjects, listObjectKeys, putListingObject } from "@/lib/storage";
import { BACKUP_PREFIX, backupKey, backupsToDelete, dumpToGzip, type BackupDb } from "./backup";

/** Reads every table of the public schema straight from Postgres, as JSON. */
export const prismaBackupDb: BackupDb = {
  async tables() {
    const rows = await prisma.$queryRaw<{ table_name: string }[]>`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    return rows.map((r) => r.table_name);
  },
  async rows(table) {
    // The name comes from the catalog and is checked against a strict pattern by dumpToGzip before it is used here.
    const rows = await prisma.$queryRawUnsafe<{ row: Record<string, unknown> }[]>(`SELECT to_jsonb(t) AS row FROM "${table}" t`);
    return rows.map((r) => r.row);
  },
};

export interface BackupDeps {
  db?: BackupDb;
  put?: (key: string, body: Uint8Array, contentType: string) => Promise<void>;
  list?: (prefix: string) => Promise<string[]>;
  remove?: (keys: string[]) => Promise<void>;
  now?: Date;
}

/** Makes today's backup, then deletes backups older than 14 days. Records the result on the settings row. */
export async function runBackup(deps: BackupDeps = {}) {
  const now = deps.now ?? new Date();
  try {
    const { data, tables, rows } = await dumpToGzip(deps.db ?? prismaBackupDb);
    const key = backupKey(now);
    await (deps.put ?? putListingObject)(key, data, "application/gzip");
    const all = await (deps.list ?? listObjectKeys)(BACKUP_PREFIX);
    const old = backupsToDelete(all, now);
    if (old.length) await (deps.remove ?? deleteListingObjects)(old);
    const note = `OK: ${tables} tables, ${rows} rows, ${(data.length / 1024).toFixed(0)} KB as ${key}; removed ${old.length} older than 14 days.`;
    await prisma.wnSetting.update({ where: { id: "singleton" }, data: { lastBackupAt: now, lastBackupNote: note } });
    return { ok: true as const, key, note };
  } catch (e) {
    const note = `FAILED: ${e instanceof Error ? e.message : "unknown error"}`.slice(0, 500);
    await prisma.wnSetting.update({ where: { id: "singleton" }, data: { lastBackupNote: note } }).catch(() => {});
    return { ok: false as const, note };
  }
}
