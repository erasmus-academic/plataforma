import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { z } from "zod";

export function readDatabaseUrl(
  key: "DATABASE_URL" | "DATABASE_ADMIN_URL",
): string {
  const parsed = z
    .url({ protocol: /^postgres(ql)?$/ })
    .safeParse(process.env[key]);
  if (!parsed.success) throw new Error(`${key} must be a PostgreSQL URL`);
  return parsed.data;
}

function openDb(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  return { pool, db: drizzle(pool) };
}

export type Db = NodePgDatabase;
/** The argument received by `db.transaction(async (tx) => ...)`. */
export type DbTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

let runtime: ReturnType<typeof openDb> | undefined;
let admin: ReturnType<typeof openDb> | undefined;

/** Lazy singleton. Validates DATABASE_URL on first use. */
export function getDb(): Db {
  runtime ??= openDb(readDatabaseUrl("DATABASE_URL"));
  return runtime.db;
}

/** Separate connection for migrations and administrative commands. */
export function getAdminDb(): Db {
  admin ??= openDb(readDatabaseUrl("DATABASE_ADMIN_URL"));
  return admin.db;
}

export async function closeDb(): Promise<void> {
  const pools = [runtime?.pool, admin?.pool];
  runtime = undefined;
  admin = undefined;
  await Promise.all(pools.map((pool) => pool?.end()));
}
