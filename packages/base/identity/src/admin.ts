import { recordAuditEvent } from "@ea/audit";
import { getAdminDb } from "@ea/db";
import { and, asc, eq, gt, isNull, notExists, or } from "drizzle-orm";
import type { Actor } from "./authorization.ts";
import {
  ensureInitialStudentMembership,
  grantMembership,
  loadActiveMemberships,
} from "./memberships.ts";
import { membership, user } from "./schema.ts";

// Admin commands. The team role is never self-service: it is only granted and
// revoked from here, by someone with access to the server. Errors never
// include the email address.

export class UserNotFoundError extends Error {
  override name = "UserNotFoundError";
  constructor() {
    super("no user with that email");
  }
}

export class EmailNotVerifiedError extends Error {
  override name = "EmailNotVerifiedError";
  constructor() {
    super("the user has not verified their email");
  }
}

export class TeamRoleAlreadyGrantedError extends Error {
  override name = "TeamRoleAlreadyGrantedError";
  constructor() {
    super("the user already has an active team membership; revoke it first");
  }
}

export class InvalidValidUntilError extends Error {
  override name = "InvalidValidUntilError";
  constructor() {
    super("validUntil must be a valid date in the future");
  }
}

async function findUserByEmail(
  executor: Pick<ReturnType<typeof getAdminDb>, "select">,
  email: string,
) {
  const [row] = await executor
    .select({ id: user.id, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.email, email.trim().toLowerCase()));
  return row;
}

/**
 * The actor of an existing account, for server-side commands that act on the
 * owner's behalf (the local demo seed, M6-03b). It carries the account's real
 * active memberships, so every module still authorises exactly as it would
 * for that person signed in; it never grants anything.
 */
export async function loadUserActorByEmail(
  email: string,
): Promise<Extract<Actor, { kind: "user" }>> {
  const [found] = await getAdminDb()
    .select({
      id: user.id,
      emailVerified: user.emailVerified,
      twoFactorEnabled: user.twoFactorEnabled,
    })
    .from(user)
    .where(eq(user.email, email.trim().toLowerCase()));
  if (!found) throw new UserNotFoundError();
  if (!found.emailVerified) throw new EmailNotVerifiedError();
  return {
    kind: "user",
    userId: found.id,
    mfaEnabled: found.twoFactorEnabled === true,
    memberships: await loadActiveMemberships(found.id),
  };
}

/** Grants a global team membership to a user with a verified email. */
export async function grantTeamRole(input: {
  email: string;
  grantedBy?: string | null;
  validUntil?: Date | null;
}): Promise<{ userId: string; membershipId: string }> {
  const now = new Date();
  if (
    input.validUntil != null &&
    !(input.validUntil.getTime() > now.getTime())
  ) {
    throw new InvalidValidUntilError();
  }
  return getAdminDb().transaction(async (tx) => {
    const found = await findUserByEmail(tx, input.email);
    if (!found) throw new UserNotFoundError();
    if (!found.emailVerified) throw new EmailNotVerifiedError();
    const [existing] = await tx
      .select({ id: membership.id })
      .from(membership)
      .where(
        and(
          eq(membership.userId, found.id),
          eq(membership.role, "team"),
          eq(membership.scopeType, "global"),
          isNull(membership.revokedAt),
          or(isNull(membership.validUntil), gt(membership.validUntil, now)),
        ),
      );
    if (existing) throw new TeamRoleAlreadyGrantedError();
    const membershipId = await grantMembership(
      {
        userId: found.id,
        role: "team",
        scopeType: "global",
        validUntil: input.validUntil ?? null,
        grantedBy: input.grantedBy ?? null,
      },
      tx,
    );
    return { userId: found.id, membershipId };
  });
}

/** Revokes every non-revoked team membership of the user. Idempotent. */
export async function revokeTeamRole(input: {
  email: string;
}): Promise<{ userId: string; revoked: number }> {
  return getAdminDb().transaction(async (tx) => {
    const found = await findUserByEmail(tx, input.email);
    if (!found) throw new UserNotFoundError();
    const revoked = await tx
      .update(membership)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(membership.userId, found.id),
          eq(membership.role, "team"),
          isNull(membership.revokedAt),
        ),
      )
      .returning({ id: membership.id });
    for (const row of revoked) {
      await recordAuditEvent(
        {
          actorUserId: null,
          action: "membership.revoked",
          subjectType: "membership",
          subjectId: row.id,
          metadata: { userId: found.id, role: "team" },
        },
        tx,
      );
    }
    return { userId: found.id, revoked: revoked.length };
  });
}

export type RepairedMembership = {
  userId: string;
  membershipId: string;
};

/**
 * Grants the initial global student membership to every user that has no rows
 * in identity.membership (e.g. after an interrupted sign-up, S-08). Users with
 * an active, expired, future or revoked membership are untouched. Idempotent
 * and safe to run concurrently. Never returns personal data.
 */
export async function repairUsersWithoutMembership(): Promise<
  RepairedMembership[]
> {
  const db = getAdminDb();
  const orphans = await db
    .select({ id: user.id })
    .from(user)
    .where(
      notExists(
        db
          .select({ id: membership.id })
          .from(membership)
          .where(eq(membership.userId, user.id)),
      ),
    )
    .orderBy(asc(user.createdAt), asc(user.id));

  const repaired: RepairedMembership[] = [];
  for (const orphan of orphans) {
    const membershipId = await ensureInitialStudentMembership(
      orphan.id,
      { repaired: true },
      db,
    );
    if (membershipId) {
      repaired.push({ userId: orphan.id, membershipId });
    }
  }
  return repaired;
}
