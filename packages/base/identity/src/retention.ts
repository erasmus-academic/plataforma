import { type Db, type DbTransaction, getDb } from "@ea/db";
import { eq, lt, or } from "drizzle-orm";
import * as schema from "./schema.ts";

type Executor = Db | DbTransaction;

/**
 * Retention window for stale rate-limit buckets (24 h). Better Auth's rate
 * limit windows are on the order of seconds to minutes, so 24 h never disturbs
 * an active bucket while ensuring client IP keys are purged promptly (S-07).
 */
export const DEFAULT_RATE_LIMIT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type PruneIdentityOptions = {
  now?: Date;
  rateLimitMaxAgeMs?: number;
};

export type PruneIdentityResult = {
  deletedSessions: number;
  deletedVerifications: number;
  deletedRateLimits: number;
};

/**
 * Deletes expired sessions, expired verification tokens and stale rate-limit
 * buckets (S-07). Idempotent; never touches `audit.event` or unexpired rows.
 */
export async function pruneExpiredIdentityData(
  options: PruneIdentityOptions = {},
  executor: Executor = getDb(),
): Promise<PruneIdentityResult> {
  const now = options.now ?? new Date();
  const rateLimitMaxAgeMs = Math.max(
    0,
    options.rateLimitMaxAgeMs ?? DEFAULT_RATE_LIMIT_MAX_AGE_MS,
  );
  const rateLimitCutoffMs = now.getTime() - rateLimitMaxAgeMs;

  return executor.transaction(async (tx) => {
    const deletedSessions = await tx
      .delete(schema.session)
      .where(lt(schema.session.expiresAt, now))
      .returning({ id: schema.session.id });

    const deletedVerifications = await tx
      .delete(schema.verification)
      .where(lt(schema.verification.expiresAt, now))
      .returning({ id: schema.verification.id });

    const deletedRateLimits = await tx
      .delete(schema.rateLimit)
      .where(lt(schema.rateLimit.lastRequest, rateLimitCutoffMs))
      .returning({ id: schema.rateLimit.id });

    return {
      deletedSessions: deletedSessions.length,
      deletedVerifications: deletedVerifications.length,
      deletedRateLimits: deletedRateLimits.length,
    };
  });
}

/**
 * Removes any pending verification rows tied to a user being deleted so no
 * reset/verification tokens outlive the account (S-07).
 */
export async function deletePendingVerificationsForUser(
  userId: string,
  email: string,
  executor: Executor = getDb(),
): Promise<number> {
  const normalizedEmail = email.toLowerCase();
  const deleted = await executor
    .delete(schema.verification)
    .where(
      or(
        eq(schema.verification.value, userId),
        eq(schema.verification.identifier, email),
        eq(schema.verification.identifier, normalizedEmail),
      ),
    )
    .returning({ id: schema.verification.id });
  return deleted.length;
}
