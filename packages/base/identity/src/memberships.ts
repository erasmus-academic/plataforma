import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import type { ActiveMembership } from "./authorization.ts";
import { membership } from "./schema.ts";

type Executor = Db | DbTransaction;

export type GrantMembershipInput = {
  userId: string;
  role: "student" | "team";
  scopeType: "global" | "institution";
  scopeId?: string | null;
  validUntil?: Date | null;
  grantedBy?: string | null;
};

/** Inserts a membership and its audit event in the same transaction. */
export async function grantMembership(
  input: GrantMembershipInput,
  executor: Executor = getDb(),
): Promise<string> {
  const run = async (tx: DbTransaction): Promise<string> => {
    const [row] = await tx
      .insert(membership)
      .values({
        userId: input.userId,
        role: input.role,
        scopeType: input.scopeType,
        scopeId: input.scopeId ?? null,
        // App clock, the same one authorize and the queries use: the database
        // clock may differ by milliseconds and would make a new grant invisible.
        validFrom: new Date(),
        validUntil: input.validUntil ?? null,
        grantedBy: input.grantedBy ?? null,
      })
      .returning({ id: membership.id });
    if (!row) throw new Error("membership insert returned no row");
    await recordAuditEvent(
      {
        actorUserId: input.grantedBy ?? null,
        action: "membership.granted",
        subjectType: "membership",
        subjectId: row.id,
        metadata: {
          userId: input.userId,
          role: input.role,
          scopeType: input.scopeType,
          scopeId: input.scopeId ?? null,
          validUntil: input.validUntil?.toISOString() ?? null,
        },
      },
      tx,
    );
    return row.id;
  };
  return executor.transaction(run);
}

/**
 * Memberships of a user that are valid at `now`. `authorize` evaluates
 * validity again: this filter only keeps the result small.
 */
export async function loadActiveMemberships(
  userId: string,
  now: Date = new Date(),
): Promise<ActiveMembership[]> {
  return getDb()
    .select({
      role: membership.role,
      scopeType: membership.scopeType,
      scopeId: membership.scopeId,
      validFrom: membership.validFrom,
      validUntil: membership.validUntil,
      revokedAt: membership.revokedAt,
    })
    .from(membership)
    .where(
      and(
        eq(membership.userId, userId),
        isNull(membership.revokedAt),
        lte(membership.validFrom, now),
        or(isNull(membership.validUntil), gt(membership.validUntil, now)),
      ),
    );
}
