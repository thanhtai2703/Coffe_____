import type { Sql } from "postgres";
import { describe, expect, it } from "vitest";
import { appliedMigrations, listMigrationFiles, pendingMigrations } from "./schema-version.js";

/** postgres.js is called as a tagged template; only the result matters here. */
function fakeSql(result: Array<{ name: string }> | Error): Sql {
  return (() =>
    result instanceof Error ? Promise.reject(result) : Promise.resolve(result)) as unknown as Sql;
}

function undefinedTableError(): Error {
  return Object.assign(new Error('relation "_meta_migrations" does not exist'), { code: "42P01" });
}

describe("schema version", () => {
  it("reads the migration files shipped with the code, in order", async () => {
    const files = await listMigrationFiles();

    expect(files.length).toBeGreaterThan(0);
    expect(files.every((file) => file.endsWith(".sql"))).toBe(true);
    expect(files).toEqual([...files].sort());
  });

  it("treats a missing migrations table as nothing applied", async () => {
    const applied = await appliedMigrations(fakeSql(undefinedTableError()));

    expect(applied.size).toBe(0);
  });

  it("rethrows errors that are not a missing table", async () => {
    const connectionRefused = Object.assign(new Error("ECONNREFUSED"), { code: "08006" });

    await expect(appliedMigrations(fakeSql(connectionRefused))).rejects.toThrow("ECONNREFUSED");
  });

  it("reports every migration as pending on an empty database", async () => {
    const files = await listMigrationFiles();

    const pending = await pendingMigrations(fakeSql(undefinedTableError()));

    expect(pending).toEqual(files);
  });

  it("reports nothing pending once every file is applied", async () => {
    const files = await listMigrationFiles();

    const pending = await pendingMigrations(fakeSql(files.map((name) => ({ name }))));

    expect(pending).toEqual([]);
  });

  // The case the boot guard exists for: code ships a migration the database
  // has not seen, so the service must refuse to start rather than serve 500s.
  it("reports only the files the database is missing", async () => {
    const files = await listMigrationFiles();
    const allButLast = files.slice(0, -1).map((name) => ({ name }));

    const pending = await pendingMigrations(fakeSql(allButLast));

    expect(pending).toEqual(files.slice(-1));
  });
});
