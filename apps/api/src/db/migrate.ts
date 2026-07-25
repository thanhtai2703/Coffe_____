import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { env } from "../config/env.js";

const migrationsDir = new URL("./migrations", import.meta.url);
const migrationsPath = fileURLToPath(migrationsDir);
const sql = postgres(env.DATABASE_URL, { max: 1 });

await sql`CREATE TABLE IF NOT EXISTS _meta_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

const files = (await readdir(migrationsDir)).filter((file) => file.endsWith(".sql")).sort();

for (const file of files) {
  const existing = await sql`SELECT name FROM _meta_migrations WHERE name = ${file}`;
  if (existing.length > 0) continue;

  const statement = await readFile(join(migrationsPath, file), "utf8");
  await sql.begin(async (tx) => {
    await tx.unsafe(statement);
    await tx`INSERT INTO _meta_migrations (name) VALUES (${file})`;
  });
  console.log(JSON.stringify({ level: "info", message: "migration applied", migration: file }));
}

await sql.end();
