import { join } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getAdminDb } from "./client.ts";

/** Applies pending migrations from packages/base/db/migrations. */
export async function runMigrations(): Promise<void> {
  // Resolved on call, not at import: bundlers (the web build) import this
  // module without ever running migrations.
  const migrationsFolder = join(import.meta.dirname, "..", "migrations");
  await migrate(getAdminDb(), { migrationsFolder });
}
