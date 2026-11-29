/**
 * The single authorization decision of the platform.
 *
 * Every operation asks `authorize(actor, action)`. Default deny: anything not
 * explicitly allowed below is forbidden.
 */

export type MembershipRole = "student" | "team";
export type MembershipScopeType = "global" | "institution";

export type ActiveMembership = {
  role: MembershipRole;
  scopeType: MembershipScopeType;
  scopeId: string | null;
  validFrom: Date;
  validUntil: Date | null;
  revokedAt: Date | null;
};

export type Actor =
  | { kind: "visitor" }
  | {
      kind: "user";
      userId: string;
      mfaEnabled: boolean;
      memberships: ActiveMembership[];
    };

/**
 * Closed union of everything that can be authorized. Every new operation of
 * the platform must be added here, with its rule in `authorize`.
 */
export type Action =
  | "student.area.enter"
  | "team.backoffice.enter"
  | "account.security.manage";

export type Decision =
  | { allowed: true }
  | {
      allowed: false;
      reason: "unauthenticated" | "forbidden" | "mfa_required";
    };

const ALLOW: Decision = { allowed: true };
const FORBIDDEN: Decision = { allowed: false, reason: "forbidden" };

/**
 * A membership counts only inside its validity window and if not revoked.
 * Checked here even if the caller already filtered (defense in depth).
 * Only global memberships count for the current actions; institution-scoped
 * ones need an operation that names the institution.
 */
function hasActiveGlobalMembership(
  memberships: ActiveMembership[],
  role: MembershipRole,
  now: Date,
): boolean {
  return memberships.some(
    (m) =>
      m.role === role &&
      m.scopeType === "global" &&
      m.revokedAt === null &&
      m.validFrom.getTime() <= now.getTime() &&
      (m.validUntil === null || m.validUntil.getTime() > now.getTime()),
  );
}

export function authorize(
  actor: Actor,
  action: Action,
  now: Date = new Date(),
): Decision {
  if (actor.kind !== "user") {
    return { allowed: false, reason: "unauthenticated" };
  }
  switch (action) {
    case "account.security.manage":
      // Every signed-in user manages their own security (2FA), whatever their
      // memberships. This is also where a team member without MFA is sent.
      return ALLOW;
    case "student.area.enter":
      return hasActiveGlobalMembership(actor.memberships, "student", now)
        ? ALLOW
        : FORBIDDEN;
    case "team.backoffice.enter":
      // Being allowed to read something never implies being allowed to review
      // it: the team role grants access to the back-office, nothing more.
      if (!hasActiveGlobalMembership(actor.memberships, "team", now)) {
        return FORBIDDEN;
      }
      return actor.mfaEnabled
        ? ALLOW
        : { allowed: false, reason: "mfa_required" };
    default:
      // Unknown action at runtime (e.g. a cast): deny.
      return FORBIDDEN;
  }
}
