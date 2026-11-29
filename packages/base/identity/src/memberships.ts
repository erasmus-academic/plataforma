import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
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
