import { join } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "./client.ts";

const migrationsFolder = join(import.meta.dirname, "..", "migrations");

/** Applies pending migrations from packages/base/db/migrations. */
export async function runMigrations(): Promise<void> {
  await migrate(getDb(), { migrationsFolder });
}
