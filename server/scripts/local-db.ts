/**
 * Runs a private PostgreSQL server from inside the project (no install, no
 * admin rights) using the `embedded-postgres` npm package. Data lives in
 * server/.pgdata. Used by start.bat / start.sh for local development only.
 *
 *   npm run db:local      (Ctrl+C stops it)
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const PORT = Number(process.env.LOCAL_DB_PORT ?? 5433);
const dataDir = join(import.meta.dirname, "..", ".pgdata");

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port: PORT,
  persistent: true,
  onLog: () => {},
});

async function main() {
  if (!existsSync(join(dataDir, "PG_VERSION"))) {
    console.log("First run: creating local database files…");
    await pg.initialise();
  }
  await pg.start();
  try {
    await pg.createDatabase("civicpulse");
  } catch {
    /* already exists */
  }
  console.log(`Local PostgreSQL running on port ${PORT} (database "civicpulse"). Keep this window open.`);
}

async function stop() {
  await pg.stop();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

main().catch(async (e) => {
  console.error(e);
  await pg.stop().catch(() => {});
  process.exit(1);
});
