import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { env } from "../config/env.js";
import { log, setServiceName } from "../lib/log.js";
import {
  MIGRATION_LOCK_KEY,
  appliedMigrations,
  listMigrationFiles,
  migrationsDir
} from "./schema-version.js";

/**
 * The single writer of the schema. Services refuse to start against pending
 * migrations (see assertSchemaReady in bootstrap.ts) rather than migrating
 * themselves, so this runs once per deploy — as a release command, or as a
 * one-shot container that the services wait on.
 */
setServiceName("migrator");

const migrationsPath = fileURLToPath(migrationsDir);
const sql = postgres(env.DATABASE_URL, { max: 1 });

await sql`CREATE TABLE IF NOT EXISTS _meta_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

// Held for the whole run and released with the session. A second migrator
// blocks here instead of racing us file by file.
await sql`SELECT pg_advisory_lock(${MIGRATION_LOCK_KEY})`;

try {
  const files = await listMigrationFiles();
  const applied = await appliedMigrations(sql);
  let count = 0;

  for (const file of files) {
    if (applied.has(file)) continue;

    const statement = await readFile(join(migrationsPath, file), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(statement);
      await tx`INSERT INTO _meta_migrations (name) VALUES (${file})`;
    });
    count += 1;
    log.info("migration applied", { migration: file });
  }

  log.info("migrations up to date", { applied: count, total: files.length });
} finally {
  await sql`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY})`;
  await sql.end();
}
