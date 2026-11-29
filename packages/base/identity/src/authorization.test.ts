import { describe, expect, it } from "vitest";
import {
  type Action,
  type ActiveMembership,
  type Actor,
  authorize,
} from "./authorization.ts";

const NOW = new Date("2030-06-15T12:00:00Z");
const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000);

function membership(
  role: "student" | "team",
  overrides: Partial<ActiveMembership> = {},
): ActiveMembership {
  return {
    role,
    scopeType: "global",
    scopeId: null,
    validFrom: hours(-24),
    validUntil: null,
    revokedAt: null,
    ...overrides,
  };
}

function user(memberships: ActiveMembership[], mfaEnabled = false): Actor {
  return { kind: "user", userId: "user_1", mfaEnabled, memberships };
}

const denied = (reason: "unauthenticated" | "forbidden" | "mfa_required") => ({
  allowed: false,
  reason,
});
const allowed = { allowed: true };

describe("authorize: student.area.enter", () => {
  const action = "student.area.enter";

  it("allows a student", () => {
    expect(authorize(user([membership("student")]), action, NOW)).toEqual(
      allowed,
    );
  });

  it("denies a visitor as unauthenticated", () => {
    expect(authorize({ kind: "visitor" }, action, NOW)).toEqual(
      denied("unauthenticated"),
    );
  });

  it("denies a user with no memberships", () => {
    expect(authorize(user([]), action, NOW)).toEqual(denied("forbidden"));
  });

  it("denies team without a student membership, even with MFA", () => {
    expect(authorize(user([membership("team")], true), action, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("allows a team user who also holds a student membership", () => {
    expect(
      authorize(user([membership("team"), membership("student")]), action, NOW),
    ).toEqual(allowed);
  });

  it("denies an expired student membership", () => {
    const m = membership("student", { validUntil: hours(-1) });
    expect(authorize(user([m]), action, NOW)).toEqual(denied("forbidden"));
  });

  it("denies a membership that expires exactly now", () => {
    const m = membership("student", { validUntil: NOW });
    expect(authorize(user([m]), action, NOW)).toEqual(denied("forbidden"));
  });

  it("denies a revoked student membership", () => {
    const m = membership("student", { revokedAt: hours(-2) });
    expect(authorize(user([m]), action, NOW)).toEqual(denied("forbidden"));
  });

  it("denies a student membership not yet valid", () => {
    const m = membership("student", { validFrom: hours(1) });
    expect(authorize(user([m]), action, NOW)).toEqual(denied("forbidden"));
  });

  it("allows a membership valid from exactly now", () => {
    const m = membership("student", { validFrom: NOW });
    expect(authorize(user([m]), action, NOW)).toEqual(allowed);
  });

  it("allows a membership that expires in the future", () => {
    const m = membership("student", { validUntil: hours(1) });
    expect(authorize(user([m]), action, NOW)).toEqual(allowed);
  });

  it("denies an institution-scoped membership for a global action", () => {
    const m = membership("student", {
      scopeType: "institution",
      scopeId: "inst_1",
    });
    expect(authorize(user([m]), action, NOW)).toEqual(denied("forbidden"));
  });
});

describe("authorize: team.backoffice.enter", () => {
  const action = "team.backoffice.enter";

  it("allows team with MFA", () => {
    expect(authorize(user([membership("team")], true), action, NOW)).toEqual(
      allowed,
    );
  });

  it("denies a visitor as unauthenticated", () => {
    expect(authorize({ kind: "visitor" }, action, NOW)).toEqual(
      denied("unauthenticated"),
    );
  });

  it("requires MFA for team", () => {
    expect(authorize(user([membership("team")], false), action, NOW)).toEqual(
      denied("mfa_required"),
    );
  });

  it("denies a student, with or without MFA", () => {
    expect(authorize(user([membership("student")], true), action, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(
      authorize(user([membership("student")], false), action, NOW),
    ).toEqual(denied("forbidden"));
  });

  it("denies a user with no memberships, even with MFA", () => {
    expect(authorize(user([], true), action, NOW)).toEqual(denied("forbidden"));
  });

  it("does not reveal mfa_required to someone without a team membership", () => {
    expect(authorize(user([], false), action, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it.each([
    ["expired", { validUntil: hours(-1) }],
    ["revoked", { revokedAt: hours(-1) }],
    ["not yet valid", { validFrom: hours(1) }],
  ])("denies a team membership that is %s, even with MFA", (_l, overrides) => {
    const m = membership("team", overrides);
    expect(authorize(user([m], true), action, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies an institution-scoped team membership", () => {
    const m = membership("team", { scopeType: "institution", scopeId: "i" });
    expect(authorize(user([m], true), action, NOW)).toEqual(
      denied("forbidden"),
    );
  });
});

describe("authorize: account.security.manage", () => {
  const action = "account.security.manage";

  it("denies a visitor as unauthenticated", () => {
    expect(authorize({ kind: "visitor" }, action, NOW)).toEqual(
      denied("unauthenticated"),
    );
  });

  it.each([
    ["no memberships", [] as ActiveMembership[]],
    ["a student", [membership("student")]],
    ["a team member", [membership("team")]],
    ["only a revoked membership", [membership("student", { revokedAt: NOW })]],
  ])("allows an authenticated user with %s, with or without MFA", (_l, ms) => {
    expect(authorize(user(ms, false), action, NOW)).toEqual(allowed);
    expect(authorize(user(ms, true), action, NOW)).toEqual(allowed);
  });

  it("does not turn the permission into access to other areas", () => {
    const actor = user([], false);
    expect(authorize(actor, "student.area.enter", NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(actor, "team.backoffice.enter", NOW)).toEqual(
      denied("forbidden"),
    );
  });
});

describe("authorize: defaults", () => {
  it("denies an unknown action at runtime", () => {
    const actor = user([membership("student"), membership("team")], true);
    expect(authorize(actor, "something.else" as Action, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies a malformed actor at runtime", () => {
    expect(
      authorize(
        { kind: "root" } as unknown as Actor,
        "student.area.enter",
        NOW,
      ),
    ).toEqual(denied("unauthenticated"));
  });

  it("uses the current time when none is given", () => {
    const m = membership("student", {
      validFrom: new Date(Date.now() - 60_000),
    });
    expect(authorize(user([m]), "student.area.enter")).toEqual(allowed);
  });
});
