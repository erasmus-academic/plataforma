import { rmSync } from "node:fs";
import { closeDb, grantRuntimeAccess, runMigrations } from "@ea/db";
import { installJobsSchema } from "@ea/jobs";
import pg from "pg";

type TestDatabase = "ea_test" | "ea_e2e";

export function testDatabaseEnv(database: TestDatabase) {
  for (const file of [".env", ".env.admin"]) {
    try {
      process.loadEnvFile(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  function testUrl(key: "DATABASE_URL" | "DATABASE_ADMIN_URL") {
    const value = process.env[key];
    if (!value)
      throw new Error(`${key} is required for ${database} (see README)`);
    const url = new URL(value);
    url.pathname = `/${database}`;
    return url.toString();
  }
  return {
    DATABASE_URL: testUrl("DATABASE_URL"),
    DATABASE_ADMIN_URL: testUrl("DATABASE_ADMIN_URL"),
  };
}

/** Recreates only the dedicated test database, then provisions both logins. */
export async function recreateTestDatabase(
  database: TestDatabase,
): Promise<void> {
  const adminUrl = new URL(process.env.DATABASE_ADMIN_URL ?? "");
  const appUrl = new URL(process.env.DATABASE_URL ?? "");
  if ([adminUrl, appUrl].some((url) => url.pathname !== `/${database}`)) {
    throw new Error(`tests must run against ${database}`);
  }
  const maintenanceUrl = new URL(adminUrl);
  maintenanceUrl.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: maintenanceUrl.toString() });
  try {
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${database}`);
  } finally {
    await admin.end();
  }
  rmSync(process.env.EMAIL_OUTBOX_FILE ?? "", { force: true });
  try {
    await runMigrations();
  } finally {
    await closeDb();
  }
  await installJobsSchema(adminUrl.toString());
  await grantRuntimeAccess();
}
