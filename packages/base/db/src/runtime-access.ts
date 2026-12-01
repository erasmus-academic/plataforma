import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import saslprep from "@mongodb-js/saslprep";
import pg from "pg";
import { readDatabaseUrl } from "./client.ts";

function scramVerifier(password: string, iterations: number): string {
  let normalized = password;
  try {
    normalized = saslprep(password) || password;
  } catch {
    // PostgreSQL uses the original password when SASLprep rejects it.
  }

  const salt = randomBytes(16);
  const salted = pbkdf2Sync(normalized, salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest("base64");
  const serverKey = createHmac("sha256", salted)
    .update("Server Key")
    .digest("base64");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey}:${serverKey}`;
}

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
    const {
      rows: [settings],
    } = await admin.query<{ iterations: number }>(
      "SELECT current_setting('scram_iterations')::int AS iterations",
    );
    if (!settings)
      throw new Error("could not read PostgreSQL SCRAM iterations");
    const verifier = scramVerifier(password, settings.iterations);
    await admin.query("BEGIN");
    try {
      await admin.query(grants);
      await admin.query(
        `ALTER ROLE ea_app PASSWORD ${admin.escapeLiteral(verifier)}`,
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
