import { rmSync } from "node:fs";
import { closeDb, runMigrations } from "@ea/db";
import { installJobsSchema } from "@ea/jobs";
import pg from "pg";

const TEST_DB = "ea_test";

/** Recreates the ea_test database from scratch and applies all migrations, jobs schema included. */
export default async function setup(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (url.pathname !== `/${TEST_DB}`) {
    throw new Error(`integration tests must run against ${TEST_DB}`);
  }
  const admin = new pg.Client({
    connectionString: Object.assign(new URL(url), {
      pathname: "/postgres",
    }).toString(),
  });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }
  rmSync(process.env.EMAIL_OUTBOX_FILE ?? "", { force: true });
  await runMigrations();
  await closeDb();
  await installJobsSchema();
}
