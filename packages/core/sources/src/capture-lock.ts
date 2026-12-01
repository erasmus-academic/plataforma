import type { DbTransaction } from "@ea/db";
import type { FileKey } from "@ea/files";
import { sql } from "drizzle-orm";

/** Call before touching the shared original or appending a review. */
export async function lockCaptureOriginal(tx: DbTransaction, key: FileKey) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
  );
}
