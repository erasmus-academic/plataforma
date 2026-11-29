import { rmSync } from "node:fs";
import { closeDb, runMigrations } from "@ea/db";
import pg from "pg";

const E2E_DB = "ea_e2e";

/** Recreates the ea_e2e database from scratch and applies all migrations. */
export default async function setup(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (url.pathname !== `/${E2E_DB}`) {
    throw new Error(`e2e tests must run against ${E2E_DB}`);
  }
  const admin = new pg.Client({
    connectionString: Object.assign(new URL(url), {
      pathname: "/postgres",
    }).toString(),
  });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${E2E_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${E2E_DB}`);
  } finally {
    await admin.end();
  }
  rmSync(process.env.EMAIL_OUTBOX_FILE ?? "", { force: true });
  await runMigrations();
  await closeDb();
}
