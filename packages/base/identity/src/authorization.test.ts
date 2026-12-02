import { describe, expect, it } from "vitest";
import {
  type Action,
  type ActiveMembership,
  type Actor,
  authorize,
  GLOBAL_RESOURCE,
  hasActiveMembership,
  membershipCovers,
  ownsResource,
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
    expect(
      authorize(user([membership("student")]), action, GLOBAL_RESOURCE, NOW),
    ).toEqual(allowed);
  });

  it("denies a visitor as unauthenticated", () => {
    expect(
      authorize({ kind: "visitor" }, action, GLOBAL_RESOURCE, NOW),
    ).toEqual(denied("unauthenticated"));
  });

  it("denies a user with no memberships", () => {
    expect(authorize(user([]), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies team without a student membership, even with MFA", () => {
    expect(
      authorize(user([membership("team")], true), action, GLOBAL_RESOURCE, NOW),
    ).toEqual(denied("forbidden"));
  });

  it("allows a team user who also holds a student membership", () => {
    expect(
      authorize(
        user([membership("team"), membership("student")]),
        action,
        GLOBAL_RESOURCE,
        NOW,
      ),
    ).toEqual(allowed);
  });

  it("denies an expired student membership", () => {
    const m = membership("student", { validUntil: hours(-1) });
    expect(authorize(user([m]), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies a membership that expires exactly now", () => {
    const m = membership("student", { validUntil: NOW });
    expect(authorize(user([m]), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies a revoked student membership", () => {
    const m = membership("student", { revokedAt: hours(-2) });
    expect(authorize(user([m]), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies a student membership not yet valid", () => {
    const m = membership("student", { validFrom: hours(1) });
    expect(authorize(user([m]), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("allows a membership valid from exactly now", () => {
    const m = membership("student", { validFrom: NOW });
    expect(authorize(user([m]), action, GLOBAL_RESOURCE, NOW)).toEqual(allowed);
  });

  it("allows a membership that expires in the future", () => {
    const m = membership("student", { validUntil: hours(1) });
    expect(authorize(user([m]), action, GLOBAL_RESOURCE, NOW)).toEqual(allowed);
  });

  it("denies an institution-scoped membership for a global action", () => {
    const m = membership("student", {
      scopeType: "institution",
      scopeId: "inst_1",
    });
    expect(authorize(user([m]), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });
});

describe.each([
  "team.backoffice.enter",
  "team.rules.manage",
  "team.sources.read",
  "team.catalog.review",
  "team.catalog.publish",
  "team.ai.cost.read",
] as const)("authorize: %s", (action) => {
  it("allows team with MFA", () => {
    expect(
      authorize(user([membership("team")], true), action, GLOBAL_RESOURCE, NOW),
    ).toEqual(allowed);
  });

  it("denies a visitor as unauthenticated", () => {
    expect(
      authorize({ kind: "visitor" }, action, GLOBAL_RESOURCE, NOW),
    ).toEqual(denied("unauthenticated"));
  });

  it("requires MFA for team", () => {
    expect(
      authorize(
        user([membership("team")], false),
        action,
        GLOBAL_RESOURCE,
        NOW,
      ),
    ).toEqual(denied("mfa_required"));
  });

  it("denies a student, with or without MFA", () => {
    expect(
      authorize(
        user([membership("student")], true),
        action,
        GLOBAL_RESOURCE,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
    expect(
      authorize(
        user([membership("student")], false),
        action,
        GLOBAL_RESOURCE,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
  });

  it("denies a user with no memberships, even with MFA", () => {
    expect(authorize(user([], true), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("does not reveal mfa_required to someone without a team membership", () => {
    expect(authorize(user([], false), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it.each([
    ["expired", { validUntil: hours(-1) }],
    ["revoked", { revokedAt: hours(-1) }],
    ["not yet valid", { validFrom: hours(1) }],
  ])("denies a team membership that is %s, even with MFA", (_l, overrides) => {
    const m = membership("team", overrides);
    expect(authorize(user([m], true), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies an institution-scoped team membership", () => {
    const m = membership("team", { scopeType: "institution", scopeId: "i" });
    expect(authorize(user([m], true), action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it.each([
    { kind: "institution", institutionId: "i" },
    { kind: "user", ownerUserId: "another_user", institutionId: "i" },
  ])("denies a $kind resource for a global action", (resource) => {
    expect(
      authorize(
        user([membership("team")], true),
        action,
        resource as never,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
  });
});

describe("authorize: account.security.manage", () => {
  const action = "account.security.manage";

  it("denies a visitor as unauthenticated", () => {
    expect(
      authorize({ kind: "visitor" }, action, GLOBAL_RESOURCE, NOW),
    ).toEqual(denied("unauthenticated"));
  });

  it.each([
    ["no memberships", [] as ActiveMembership[]],
    ["a student", [membership("student")]],
    ["a team member", [membership("team")]],
    ["only a revoked membership", [membership("student", { revokedAt: NOW })]],
  ])("allows an authenticated user with %s, with or without MFA", (_l, ms) => {
    expect(authorize(user(ms, false), action, GLOBAL_RESOURCE, NOW)).toEqual(
      allowed,
    );
    expect(authorize(user(ms, true), action, GLOBAL_RESOURCE, NOW)).toEqual(
      allowed,
    );
  });

  it("does not turn the permission into access to other areas", () => {
    const actor = user([], false);
    expect(
      authorize(actor, "student.area.enter", GLOBAL_RESOURCE, NOW),
    ).toEqual(denied("forbidden"));
    expect(
      authorize(actor, "team.backoffice.enter", GLOBAL_RESOURCE, NOW),
    ).toEqual(denied("forbidden"));
  });
});

describe("authorize: defaults", () => {
  it("denies an unknown action at runtime", () => {
    const actor = user([membership("student"), membership("team")], true);
    expect(
      authorize(
        actor,
        "something.else" as Action,
        GLOBAL_RESOURCE as never,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
  });

  it("denies a malformed actor at runtime", () => {
    expect(
      authorize(
        { kind: "root" } as unknown as Actor,
        "student.area.enter",
        GLOBAL_RESOURCE,
        NOW,
      ),
    ).toEqual(denied("unauthenticated"));
  });

  it("uses the current time when none is given", () => {
    const m = membership("student", {
      validFrom: new Date(Date.now() - 60_000),
    });
    expect(authorize(user([m]), "student.area.enter", GLOBAL_RESOURCE)).toEqual(
      allowed,
    );
  });
});

describe("authorize: catalog.public.read", () => {
  const action = "catalog.public.read";
  const visitor = { kind: "visitor" } satisfies Actor;

  it.each([
    ["visitor", visitor],
    ["student", user([membership("student")])],
    ["team without MFA", user([membership("team")])],
    ["team with MFA", user([membership("team")], true)],
    [
      "expired membership",
      user([membership("team", { validUntil: NOW })], true),
    ],
    [
      "revoked membership",
      user([membership("team", { revokedAt: hours(-1) })], true),
    ],
    [
      "future membership",
      user([membership("team", { validFrom: hours(1) })], true),
    ],
    [
      "scoped membership",
      user(
        [membership("team", { scopeType: "institution", scopeId: "other" })],
        true,
      ),
    ],
  ] as const)("allows %s to read only the global catalog", (_name, actor) => {
    expect(authorize(actor, action, GLOBAL_RESOURCE, NOW)).toEqual(allowed);
    for (const resource of [
      { kind: "institution", institutionId: "other" },
      { kind: "user", ownerUserId: "user_2", institutionId: null },
      undefined,
    ]) {
      expect(authorize(actor, action, resource as never, NOW)).toEqual(
        denied("forbidden"),
      );
    }
  });

  it.each([
    "student.area.enter",
    "team.backoffice.enter",
    "team.institutions.manage",
    "team.rules.manage",
    "team.ai.cost.read",
    "account.security.manage",
  ] as const)(
    "keeps %s private for a visitor who can read the catalog",
    (privateAction) => {
      expect(authorize(visitor, action, GLOBAL_RESOURCE, NOW)).toEqual(allowed);
      expect(authorize(visitor, privateAction, GLOBAL_RESOURCE, NOW)).toEqual(
        denied("unauthenticated"),
      );
    },
  );
});

describe("resources and scope (I1-15)", () => {
  const INST_A = "inst_a";
  const INST_B = "inst_b";
  const instA = { kind: "institution", institutionId: INST_A } as const;
  const instB = { kind: "institution", institutionId: INST_B } as const;
  const ownedByUser1InA = {
    kind: "user",
    ownerUserId: "user_1",
    institutionId: INST_A,
  } as const;
  const ownedByUser2InA = {
    kind: "user",
    ownerUserId: "user_2",
    institutionId: INST_A,
  } as const;
  const ownedWithoutInstitution = {
    kind: "user",
    ownerUserId: "user_2",
    institutionId: null,
  } as const;
  const scopedTo = (id: string) => ({
    scopeType: "institution" as const,
    scopeId: id,
  });

  describe("membershipCovers", () => {
    const global = { scopeType: "global" as const, scopeId: null };

    it("a global membership covers every kind of resource", () => {
      for (const r of [GLOBAL_RESOURCE, instA, ownedByUser2InA]) {
        expect(membershipCovers(global, r)).toBe(true);
      }
    });

    it("an institution membership covers that institution's resources", () => {
      expect(membershipCovers(scopedTo(INST_A), instA)).toBe(true);
      expect(membershipCovers(scopedTo(INST_A), ownedByUser2InA)).toBe(true);
    });

    it("an institution membership never covers another institution", () => {
      expect(membershipCovers(scopedTo(INST_B), instA)).toBe(false);
      expect(membershipCovers(scopedTo(INST_B), ownedByUser2InA)).toBe(false);
    });

    it("an institution membership never covers global resources", () => {
      expect(membershipCovers(scopedTo(INST_A), GLOBAL_RESOURCE)).toBe(false);
    });

    it("an institution membership never covers things with no institution", () => {
      expect(membershipCovers(scopedTo(INST_A), ownedWithoutInstitution)).toBe(
        false,
      );
    });

    it("an institution membership without an id covers nothing", () => {
      expect(
        membershipCovers({ scopeType: "institution", scopeId: null }, instA),
      ).toBe(false);
    });
  });

  describe("hasActiveMembership, negative cases per actor", () => {
    const teamInA = (overrides: Partial<ActiveMembership> = {}) =>
      membership("team", { ...scopedTo(INST_A), ...overrides });

    it("a visitor holds nothing", () => {
      expect(hasActiveMembership({ kind: "visitor" }, "team", instA, NOW)).toBe(
        false,
      );
    });

    it("a student holds no team membership", () => {
      expect(
        hasActiveMembership(user([membership("student")]), "team", instA, NOW),
      ).toBe(false);
    });

    it("counts an active membership of the right institution", () => {
      expect(hasActiveMembership(user([teamInA()]), "team", instA, NOW)).toBe(
        true,
      );
    });

    it.each([
      ["expired", { validUntil: hours(-1) }],
      ["expiring exactly now", { validUntil: NOW }],
      ["revoked", { revokedAt: hours(-1) }],
      ["not yet valid", { validFrom: hours(1) }],
    ])("ignores a %s membership of the right institution", (_label, o) => {
      expect(hasActiveMembership(user([teamInA(o)]), "team", instA, NOW)).toBe(
        false,
      );
    });

    it("ignores a membership of another institution", () => {
      expect(hasActiveMembership(user([teamInA()]), "team", instB, NOW)).toBe(
        false,
      );
    });

    it("ignores an institution membership for a global resource", () => {
      expect(
        hasActiveMembership(user([teamInA()]), "team", GLOBAL_RESOURCE, NOW),
      ).toBe(false);
    });
  });

  describe("ownsResource", () => {
    it("a user owns their own resource", () => {
      expect(ownsResource(user([]), ownedByUser1InA)).toBe(true);
    });

    it("a user does not own another user's resource", () => {
      expect(ownsResource(user([]), ownedByUser2InA)).toBe(false);
    });

    it("a visitor owns nothing", () => {
      expect(ownsResource({ kind: "visitor" }, ownedByUser1InA)).toBe(false);
    });

    it("global and institution resources belong to no user", () => {
      expect(ownsResource(user([]), GLOBAL_RESOURCE)).toBe(false);
      expect(ownsResource(user([]), instA)).toBe(false);
    });
  });

  it("demonstrates why resources must come from stored data: a tampered institution id in the request grants nothing", () => {
    // The actor is staff of institution B. The record really belongs to A,
    // but the request claims B. The resource comes from the stored record.
    const actor = user([membership("team", scopedTo(INST_B))], true);
    const stored = new Map([["record_1", { institutionId: INST_A }]]);
    const request = { recordId: "record_1", institutionId: INST_B };

    const record = stored.get(request.recordId);
    const resource = {
      kind: "institution",
      institutionId: record?.institutionId ?? "",
    } as const;

    expect(hasActiveMembership(actor, "team", resource, NOW)).toBe(false);
    // Had the request been trusted, access would have been granted.
    expect(
      hasActiveMembership(
        actor,
        "team",
        { kind: "institution", institutionId: request.institutionId },
        NOW,
      ),
    ).toBe(true);
  });

  describe("global actions only accept the global resource", () => {
    const staffOfA = user(
      [
        membership("student", scopedTo(INST_A)),
        membership("team", scopedTo(INST_A)),
      ],
      true,
    );

    it.each([
      "student.area.enter",
      "team.backoffice.enter",
      "account.security.manage",
    ] as const)("%s denies a non-global resource passed by a cast", (a) => {
      expect(authorize(staffOfA, a, instA as never, NOW)).toEqual(
        denied("forbidden"),
      );
    });

    it("denies a missing resource passed by a cast", () => {
      expect(
        authorize(
          user([membership("student")]),
          "student.area.enter",
          undefined as never,
          NOW,
        ),
      ).toEqual(denied("forbidden"));
    });

    it("rejects a non-global resource at compile time", () => {
      // @ts-expect-error: global actions take a GlobalResource only.
      const decision = authorize(staffOfA, "student.area.enter", instA, NOW);
      expect(decision).toEqual(denied("forbidden"));
    });
  });
});

describe("authorize: team.institutions.manage", () => {
  const action = "team.institutions.manage";

  it.each([
    { actor: { kind: "visitor" } satisfies Actor, reason: "unauthenticated" },
    { actor: user([membership("student")], true), reason: "forbidden" },
    { actor: user([membership("team")]), reason: "mfa_required" },
    {
      actor: user(
        [
          membership("team", {
            scopeType: "institution",
            scopeId: "inst_other",
          }),
        ],
        true,
      ),
      reason: "forbidden",
    },
    {
      actor: user([membership("team", { validFrom: hours(1) })], true),
      reason: "forbidden",
    },
    {
      actor: user([membership("team", { validUntil: NOW })], true),
      reason: "forbidden",
    },
    {
      actor: user([membership("team", { revokedAt: hours(-1) })], true),
      reason: "forbidden",
    },
  ] as const)("denies invalid actors ($reason)", ({ actor, reason }) => {
    expect(authorize(actor, action, GLOBAL_RESOURCE, NOW)).toEqual(
      denied(reason),
    );
  });

  it("allows an active global team member with MFA and rejects non-global resources", () => {
    const actor = user([membership("team")], true);
    expect(authorize(actor, action, GLOBAL_RESOURCE, NOW)).toEqual(allowed);
    expect(
      authorize(
        actor,
        action,
        { kind: "institution", institutionId: "inst_other" } as never,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
    expect(
      authorize(
        actor,
        action,
        { kind: "user", ownerUserId: "other", institutionId: null } as never,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
  });
});

describe("authorize: student.context.manage (UserResource, I2-08)", () => {
  const action = "student.context.manage";
  const ownResource = {
    kind: "user" as const,
    ownerUserId: "user_1",
    institutionId: "inst_a",
  };
  const ownNoInstitution = {
    kind: "user" as const,
    ownerUserId: "user_1",
    institutionId: null,
  };
  const otherUserResource = {
    kind: "user" as const,
    ownerUserId: "user_2",
    institutionId: "inst_a",
  };

  it("denies a visitor as unauthenticated", () => {
    expect(authorize({ kind: "visitor" }, action, ownResource, NOW)).toEqual(
      denied("unauthenticated"),
    );
  });

  it("allows the owner student with active global or matching institution student membership", () => {
    const globalStudent = user([membership("student")], false);
    expect(authorize(globalStudent, action, ownResource, NOW)).toEqual(allowed);
    expect(authorize(globalStudent, action, ownNoInstitution, NOW)).toEqual(
      allowed,
    );

    const scopedStudent = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_a",
        }),
      ],
      false,
    );
    expect(authorize(scopedStudent, action, ownResource, NOW)).toEqual(allowed);
  });

  it("denies another student (global or same institution) from accessing another user's context", () => {
    const otherGlobalStudent = user([membership("student")], true);
    expect(
      authorize(otherGlobalStudent, action, otherUserResource, NOW),
    ).toEqual(denied("forbidden"));

    const otherSameInstStudent = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_a",
        }),
      ],
      false,
    );
    expect(
      authorize(otherSameInstStudent, action, otherUserResource, NOW),
    ).toEqual(denied("forbidden"));
  });

  it("denies team members (with or without MFA, even with a student role) from accessing another user's context without consent", () => {
    const teamNoMfa = user([membership("team")], false);
    const teamWithMfa = user([membership("team")], true);
    const teamAndStudent = user(
      [membership("team"), membership("student")],
      true,
    );

    expect(authorize(teamNoMfa, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamWithMfa, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamWithMfa, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamAndStudent, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies an institution-scoped student on another institution or null institution", () => {
    const scopedOtherInst = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_b",
        }),
      ],
      false,
    );
    expect(authorize(scopedOtherInst, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(scopedOtherInst, action, ownNoInstitution, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it.each([
    ["no memberships", [] as ActiveMembership[]],
    ["expired", [membership("student", { validUntil: hours(-1) })]],
    ["revoked", [membership("student", { revokedAt: hours(-1) })]],
    ["not yet valid", [membership("student", { validFrom: hours(1) })]],
  ])("denies owner when student membership is %s", (_label, ms) => {
    expect(authorize(user(ms, true), action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies wrong resource kinds at runtime (defense in depth)", () => {
    const actor = user([membership("student")], true);
    expect(authorize(actor, action, GLOBAL_RESOURCE as never, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(
      authorize(
        actor,
        action,
        { kind: "institution", institutionId: "inst_a" } as never,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
  });
});

describe.each([
  ["student.destinations.manage", "I3-03"] as const,
  ["student.screening.read", "I3-04"] as const,
])("authorize: %s (UserResource, %s)", (action, _pkg) => {
  const ownResource = {
    kind: "user" as const,
    ownerUserId: "user_1",
    institutionId: "inst_a",
  };
  const ownNoInstitution = {
    kind: "user" as const,
    ownerUserId: "user_1",
    institutionId: null,
  };
  const otherUserResource = {
    kind: "user" as const,
    ownerUserId: "user_2",
    institutionId: "inst_a",
  };

  it("denies a visitor as unauthenticated", () => {
    expect(authorize({ kind: "visitor" }, action, ownResource, NOW)).toEqual(
      denied("unauthenticated"),
    );
  });

  it("allows the owner student with active global or matching institution student membership", () => {
    const globalStudent = user([membership("student")], false);
    expect(authorize(globalStudent, action, ownResource, NOW)).toEqual(allowed);
    expect(authorize(globalStudent, action, ownNoInstitution, NOW)).toEqual(
      allowed,
    );

    const scopedStudent = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_a",
        }),
      ],
      false,
    );
    expect(authorize(scopedStudent, action, ownResource, NOW)).toEqual(allowed);

    const dualRoleOwner = user(
      [membership("team"), membership("student")],
      true,
    );
    expect(authorize(dualRoleOwner, action, ownResource, NOW)).toEqual(allowed);
  });

  it("denies another student (global or same institution) from accessing another user's resource", () => {
    const otherGlobalStudent = user([membership("student")], true);
    expect(
      authorize(otherGlobalStudent, action, otherUserResource, NOW),
    ).toEqual(denied("forbidden"));

    const otherSameInstStudent = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_a",
        }),
      ],
      false,
    );
    expect(
      authorize(otherSameInstStudent, action, otherUserResource, NOW),
    ).toEqual(denied("forbidden"));
  });

  it("denies team members (with or without MFA, and even with a student role on another user's resource)", () => {
    const teamNoMfa = user([membership("team")], false);
    const teamWithMfa = user([membership("team")], true);
    const teamAndStudent = user(
      [membership("team"), membership("student")],
      true,
    );

    expect(authorize(teamNoMfa, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamWithMfa, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamNoMfa, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamWithMfa, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamAndStudent, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies an institution-scoped student on another institution or null institution", () => {
    const scopedOtherInst = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_b",
        }),
      ],
      false,
    );
    expect(authorize(scopedOtherInst, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(scopedOtherInst, action, ownNoInstitution, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it.each([
    ["no memberships", [] as ActiveMembership[]],
    ["expired", [membership("student", { validUntil: hours(-1) })]],
    ["expiring exactly now", [membership("student", { validUntil: NOW })]],
    ["revoked", [membership("student", { revokedAt: hours(-1) })]],
    ["not yet valid", [membership("student", { validFrom: hours(1) })]],
  ])("denies owner when student membership is %s", (_label, ms) => {
    expect(authorize(user(ms, true), action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies wrong or missing resource kinds at runtime and at compile time", () => {
    const actor = user([membership("student")], true);
    expect(authorize(actor, action, GLOBAL_RESOURCE as never, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(
      authorize(
        actor,
        action,
        { kind: "institution", institutionId: "inst_a" } as never,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
    expect(authorize(actor, action, undefined as never, NOW)).toEqual(
      denied("forbidden"),
    );
    // @ts-expect-error: student.screening.read and student.destinations.manage require a UserResource.
    const decision = authorize(actor, action, GLOBAL_RESOURCE, NOW);
    expect(decision).toEqual(denied("forbidden"));
  });
});

describe("authorize: student.proposals.manage (UserResource, I2-10)", () => {
  const action = "student.proposals.manage";
  const ownResource = {
    kind: "user" as const,
    ownerUserId: "user_1",
    institutionId: "inst_a",
  };
  const ownNoInstitution = {
    kind: "user" as const,
    ownerUserId: "user_1",
    institutionId: null,
  };
  const otherUserResource = {
    kind: "user" as const,
    ownerUserId: "user_2",
    institutionId: "inst_a",
  };

  it("denies a visitor as unauthenticated", () => {
    expect(authorize({ kind: "visitor" }, action, ownResource, NOW)).toEqual(
      denied("unauthenticated"),
    );
  });

  it("allows the owner student with active global or matching institution student membership", () => {
    const globalStudent = user([membership("student")], false);
    expect(authorize(globalStudent, action, ownResource, NOW)).toEqual(allowed);
    expect(authorize(globalStudent, action, ownNoInstitution, NOW)).toEqual(
      allowed,
    );

    const scopedStudent = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_a",
        }),
      ],
      false,
    );
    expect(authorize(scopedStudent, action, ownResource, NOW)).toEqual(allowed);
  });

  it("denies another student (global or same institution) from accessing another user's proposals", () => {
    const otherGlobalStudent = user([membership("student")], true);
    expect(
      authorize(otherGlobalStudent, action, otherUserResource, NOW),
    ).toEqual(denied("forbidden"));

    const otherSameInstStudent = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_a",
        }),
      ],
      false,
    );
    expect(
      authorize(otherSameInstStudent, action, otherUserResource, NOW),
    ).toEqual(denied("forbidden"));
  });

  it("denies team members (with or without MFA, even with a student role) from accessing another user's proposals", () => {
    const teamNoMfa = user([membership("team")], false);
    const teamWithMfa = user([membership("team")], true);
    const teamAndStudent = user(
      [membership("team"), membership("student")],
      true,
    );

    expect(authorize(teamNoMfa, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamWithMfa, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamWithMfa, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamAndStudent, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies an institution-scoped student on another institution or null institution", () => {
    const scopedOtherInst = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_b",
        }),
      ],
      false,
    );
    expect(authorize(scopedOtherInst, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(scopedOtherInst, action, ownNoInstitution, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it.each([
    ["no memberships", [] as ActiveMembership[]],
    ["expired", [membership("student", { validUntil: hours(-1) })]],
    ["expiring exactly now", [membership("student", { validUntil: NOW })]],
    ["revoked", [membership("student", { revokedAt: hours(-1) })]],
    ["not yet valid", [membership("student", { validFrom: hours(1) })]],
  ])("denies owner when student membership is %s", (_label, ms) => {
    expect(authorize(user(ms, true), action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies wrong or missing resource kinds at runtime (defense in depth)", () => {
    const actor = user([membership("student")], true);
    expect(authorize(actor, action, GLOBAL_RESOURCE as never, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(
      authorize(
        actor,
        action,
        { kind: "institution", institutionId: "inst_a" } as never,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
    expect(authorize(actor, action, undefined as never, NOW)).toEqual(
      denied("forbidden"),
    );
  });
});

describe("authorize: student.analysis.manage (UserResource, I2-06a)", () => {
  const action = "student.analysis.manage";
  const ownResource = {
    kind: "user" as const,
    ownerUserId: "user_1",
    institutionId: "inst_a",
  };
  const ownNoInstitution = {
    kind: "user" as const,
    ownerUserId: "user_1",
    institutionId: null,
  };
  const otherUserResource = {
    kind: "user" as const,
    ownerUserId: "user_2",
    institutionId: "inst_a",
  };

  it("denies a visitor as unauthenticated", () => {
    expect(authorize({ kind: "visitor" }, action, ownResource, NOW)).toEqual(
      denied("unauthenticated"),
    );
  });

  it("allows the owner student with active global or matching institution student membership", () => {
    const globalStudent = user([membership("student")], false);
    expect(authorize(globalStudent, action, ownResource, NOW)).toEqual(allowed);
    expect(authorize(globalStudent, action, ownNoInstitution, NOW)).toEqual(
      allowed,
    );

    const scopedStudent = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_a",
        }),
      ],
      false,
    );
    expect(authorize(scopedStudent, action, ownResource, NOW)).toEqual(allowed);

    const dualRoleOwner = user(
      [membership("team"), membership("student")],
      true,
    );
    expect(authorize(dualRoleOwner, action, ownResource, NOW)).toEqual(allowed);
  });

  it("denies another student (global or same institution) from managing another user's analysis", () => {
    const otherGlobalStudent = user([membership("student")], true);
    expect(
      authorize(otherGlobalStudent, action, otherUserResource, NOW),
    ).toEqual(denied("forbidden"));

    const otherSameInstStudent = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_a",
        }),
      ],
      false,
    );
    expect(
      authorize(otherSameInstStudent, action, otherUserResource, NOW),
    ).toEqual(denied("forbidden"));
  });

  it("denies team members (with or without MFA, and even with student role on another user's resource)", () => {
    const teamNoMfa = user([membership("team")], false);
    const teamWithMfa = user([membership("team")], true);
    const teamAndStudent = user(
      [membership("team"), membership("student")],
      true,
    );

    expect(authorize(teamNoMfa, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamWithMfa, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamNoMfa, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamWithMfa, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(teamAndStudent, action, otherUserResource, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies an institution-scoped student on another institution or null institution", () => {
    const scopedOtherInst = user(
      [
        membership("student", {
          scopeType: "institution",
          scopeId: "inst_b",
        }),
      ],
      false,
    );
    expect(authorize(scopedOtherInst, action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(authorize(scopedOtherInst, action, ownNoInstitution, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it.each([
    ["no memberships", [] as ActiveMembership[]],
    ["expired", [membership("student", { validUntil: hours(-1) })]],
    ["expiring exactly now", [membership("student", { validUntil: NOW })]],
    ["revoked", [membership("student", { revokedAt: hours(-1) })]],
    ["not yet valid", [membership("student", { validFrom: hours(1) })]],
  ])("denies owner when student membership is %s", (_label, ms) => {
    expect(authorize(user(ms, true), action, ownResource, NOW)).toEqual(
      denied("forbidden"),
    );
  });

  it("denies wrong or missing resource kinds at runtime and at compile time", () => {
    const actor = user([membership("student")], true);
    expect(authorize(actor, action, GLOBAL_RESOURCE as never, NOW)).toEqual(
      denied("forbidden"),
    );
    expect(
      authorize(
        actor,
        action,
        { kind: "institution", institutionId: "inst_a" } as never,
        NOW,
      ),
    ).toEqual(denied("forbidden"));
    expect(authorize(actor, action, undefined as never, NOW)).toEqual(
      denied("forbidden"),
    );
    // @ts-expect-error: student.analysis.manage requires a UserResource.
    const decision = authorize(actor, action, GLOBAL_RESOURCE, NOW);
    expect(decision).toEqual(denied("forbidden"));
  });
});
