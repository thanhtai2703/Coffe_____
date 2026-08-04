import { readdir } from "node:fs/promises";
import type { Sql } from "postgres";

/**
 * Resolved against this module's own location, so it points at `dist/db/migrations`
 * once compiled. The .sql files are not emitted by tsc — every image that runs a
 * service must copy them, because the boot guard below reads them too.
 */
export const migrationsDir = new URL("./migrations", import.meta.url);

/**
 * One fixed key for the migration advisory lock. Two migrators starting together
 * (a redeploy racing a compose restart) then serialise instead of both applying
 * the same file: the loser waits, re-reads _meta_migrations, and finds nothing
 * left to do.
 */
export const MIGRATION_LOCK_KEY = 4_071_120_240;

const UNDEFINED_TABLE = "42P01";

export async function listMigrationFiles(): Promise<string[]> {
  const files = await readdir(migrationsDir);
  return files.filter((file) => file.endsWith(".sql")).sort();
}

/** Empty when the migrations table does not exist yet — nothing has ever run. */
export async function appliedMigrations(sql: Sql): Promise<Set<string>> {
  try {
    const rows = await sql<Array<{ name: string }>>`SELECT name FROM _meta_migrations`;
    return new Set(rows.map((row) => row.name));
  } catch (err) {
    if ((err as { code?: string }).code === UNDEFINED_TABLE) return new Set();
    throw err;
  }
}

export async function pendingMigrations(sql: Sql): Promise<string[]> {
  const [files, applied] = await Promise.all([listMigrationFiles(), appliedMigrations(sql)]);
  return files.filter((file) => !applied.has(file));
}
