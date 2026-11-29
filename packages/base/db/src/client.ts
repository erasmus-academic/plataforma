import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

export type Db = NodePgDatabase;
/** The argument received by `db.transaction(async (tx) => ...)`. */
export type DbTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

let pool: pg.Pool | undefined;
let db: Db | undefined;

/** Lazy singleton. Validates DATABASE_URL on first use. */
export function getDb(): Db {
  if (!db) {
    const { DATABASE_URL } = envSchema.parse(process.env);
    pool = new pg.Pool({ connectionString: DATABASE_URL });
    db = drizzle(pool);
  }
  return db;
}

export async function closeDb(): Promise<void> {
  const current = pool;
  pool = undefined;
  db = undefined;
  await current?.end();
}
