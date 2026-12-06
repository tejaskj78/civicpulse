/**
 * Recreates the test database from the committed Prisma migration SQL, so the
 * tests exercise exactly what `prisma migrate deploy` will create.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:5432/civicpulse_test");
  const dbName = url.pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = "/postgres";

  const a = new pg.Client({ connectionString: admin.toString() });
  await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await a.query(`CREATE DATABASE "${dbName}"`);
  await a.end();

  const c = new pg.Client({ connectionString: url.toString() });
  await c.connect();
  const dir = join(import.meta.dirname, "..", "prisma", "migrations");
  for (const m of readdirSync(dir).filter((d) => /^\d+_/.test(d)).sort()) {
    await c.query(readFileSync(join(dir, m, "migration.sql"), "utf8"));
  }
  await c.end();
}
