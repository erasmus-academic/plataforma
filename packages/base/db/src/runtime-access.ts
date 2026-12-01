import { readFile } from "node:fs/promises";
import pg from "pg";
import { readDatabaseUrl } from "./client.ts";

/** Reconciles the application login and its grants after both schema migrations. */
export async function grantRuntimeAccess(): Promise<void> {
  const adminUrl = new URL(readDatabaseUrl("DATABASE_ADMIN_URL"));
  const appUrl = new URL(readDatabaseUrl("DATABASE_URL"));
  const password = decodeURIComponent(appUrl.password);
  if (
    !password ||
    appUrl.username !== "ea_app" ||
    password === decodeURIComponent(adminUrl.password)
  ) {
    throw new Error(
      "DATABASE_URL must use ea_app with a password distinct from the administrator's",
    );
  }
  if (appUrl.host !== adminUrl.host || appUrl.pathname !== adminUrl.pathname) {
    throw new Error(
      "DATABASE_URL and DATABASE_ADMIN_URL must target the same database",
    );
  }
  const grants = await readFile(
    new URL("runtime-access.sql", import.meta.url),
    "utf8",
  );
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  try {
    await admin.connect();
    await admin.query("BEGIN");
    try {
      await admin.query(grants);
      await admin.query(
        `ALTER ROLE ea_app PASSWORD ${admin.escapeLiteral(password)}`,
      );
      await admin.query("COMMIT");
    } catch (error) {
      await admin.query("ROLLBACK");
      throw error;
    }
  } finally {
    await admin.end();
  }

  const app = new pg.Client({ connectionString: appUrl.toString() });
  try {
    await app.connect();
    const { rows } = await app.query<{ current_user: string }>(
      "SELECT current_user",
    );
    if (rows[0]?.current_user !== "ea_app")
      throw new Error("expected the ea_app login");
    await app.query(
      'SELECT id FROM identity."user" LIMIT 0; SELECT version FROM jobs.version LIMIT 0',
    );
  } finally {
    await app.end();
  }
}
