import { type Db, type DbTransaction, getDb } from "@ea/db";
import { registerAccountDeletionCleanup } from "@ea/identity";
import { eq } from "drizzle-orm";
import {
  destinationInterest,
  proposalDraft,
  studentContext,
} from "./schema.ts";

type Executor = Db | DbTransaction;

export type PurgeMutableStudentDataResult = {
  studentContexts: number;
  destinationInterests: number;
  proposalDrafts: number;
};

/**
 * Deletes the mutable data `mobility` keeps for a user: academic context,
 * destinations under study and proposal drafts (S-07, S-17, ADR-014).
 *
 * Atomic (one transaction) and idempotent: a user without data, or a second
 * call, deletes nothing and succeeds. It works from the opaque `userId` alone,
 * with the `DELETE` permissions `ea_app` already has, and records no audit
 * event of its own (`user.deleted` already covers the account).
 *
 * It deliberately does NOT touch `mobility.proposal_version`,
 * `mobility.proposal_export` or the `exports/` blobs: what to do with saved
 * immutable versions waits for the legal consultation (Q-06).
 */
export async function purgeMutableStudentDataForUser(
  userId: string,
  executor: Executor = getDb(),
): Promise<PurgeMutableStudentDataResult> {
  if (userId.length === 0) {
    throw new Error("purgeMutableStudentDataForUser needs a user id");
  }

  return executor.transaction(async (tx) => {
    const contexts = await tx
      .delete(studentContext)
      .where(eq(studentContext.userId, userId))
      .returning({ id: studentContext.id });
    const interests = await tx
      .delete(destinationInterest)
      .where(eq(destinationInterest.userId, userId))
      .returning({ id: destinationInterest.id });
    const drafts = await tx
      .delete(proposalDraft)
      .where(eq(proposalDraft.userId, userId))
      .returning({ id: proposalDraft.id });

    return {
      studentContexts: contexts.length,
      destinationInterests: interests.length,
      proposalDrafts: drafts.length,
    };
  });
}

/** Name under which `mobility` registers in the identity cleanup registry. */
export const MOBILITY_ACCOUNT_DELETION_CLEANUP = "mobility";

/**
 * Plugs `purgeMutableStudentDataForUser` into account deletion (S-07). Call it
 * once when the gate initializes authentication; repeating it is harmless.
 * Returns a function that removes the registration.
 */
export function registerMobilityAccountDeletionCleanup(): () => void {
  return registerAccountDeletionCleanup(
    MOBILITY_ACCOUNT_DELETION_CLEANUP,
    async (userId) => {
      await purgeMutableStudentDataForUser(userId);
    },
  );
}
