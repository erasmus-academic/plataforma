import { recordAuditEvent } from "@ea/audit";
import { verifyCoursesAccreditedForStudyPlans } from "@ea/catalog";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { type Actor, authorize, type UserResource } from "@ea/identity";
import {
  listCurrentStudyPlanIdsForDegree,
  resolveAcademicSelection,
} from "@ea/institutions";
import { and, eq } from "drizzle-orm";
import { type MobilityPeriod, studentContext } from "./schema.ts";
import {
  contextIdSchema,
  studentContextInput,
  studentOriginCoursesInput,
} from "./validation.ts";

export type { MobilityPeriod };
export type StudentContextRecord = typeof studentContext.$inferSelect;

export type StudentContextTarget = {
  contextId?: string;
  ownerUserId?: string;
};

export type StudentContextReadAction =
  | "student.context.manage"
  | "student.screening.read"
  | "student.analysis.manage";

export type ContextAuthError = "unauthenticated" | "forbidden" | "mfa_required";

export type GetStudentContextResult =
  | { ok: true; context: StudentContextRecord | null }
  | { ok: false; error: ContextAuthError | "invalid" };

export type SaveStudentContextResult =
  | { ok: true; context: StudentContextRecord; created: boolean }
  | {
      ok: false;
      error: ContextAuthError | "invalid" | "reference" | "conflict";
    };

export type DeleteStudentContextResult =
  | { ok: true; deleted: boolean; id: string | null }
  | { ok: false; error: ContextAuthError | "invalid" };

function resourceFromRow(row: {
  userId: string;
  institutionId: string;
}): UserResource {
  return {
    kind: "user",
    ownerUserId: row.userId,
    institutionId: row.institutionId,
  };
}

/**
 * Checks whether an authenticated actor has an active student membership
 * when no context row exists yet (including institution-scoped students whose
 * context has not been created yet).
 */
function canAuthorizeBlankOwnContext(
  actor: Extract<Actor, { kind: "user" }>,
  action: StudentContextReadAction,
  now: Date,
): boolean {
  const globalDecision = authorize(
    actor,
    action,
    { kind: "user", ownerUserId: actor.userId, institutionId: null },
    now,
  );
  if (globalDecision.allowed) return true;

  // An institution-scoped student may access their own absent context
  // if they hold at least one active student membership for any institution.
  return actor.memberships.some((m) => {
    if (m.role !== "student" || m.scopeType !== "institution" || !m.scopeId) {
      return false;
    }
    return authorize(
      actor,
      action,
      { kind: "user", ownerUserId: actor.userId, institutionId: m.scopeId },
      now,
    ).allowed;
  });
}

function canManageBlankOwnContext(
  actor: Extract<Actor, { kind: "user" }>,
  now: Date,
): boolean {
  return canAuthorizeBlankOwnContext(actor, "student.context.manage", now);
}

async function validateOriginCourses(
  selection: Pick<
    StudentContextRecord,
    "institutionId" | "degreeId" | "studyPlanId"
  >,
  originCourseIds: readonly string[],
  current: StudentContextRecord | undefined,
  tx: DbTransaction,
): Promise<boolean> {
  // Keep prior choices when editing the profile within the same institution,
  // even when a plan change or a catalog update makes them unavailable.
  const priorIds = new Set(
    current?.institutionId === selection.institutionId
      ? current.originCourseIds
      : [],
  );
  const addedIds = originCourseIds.filter((id) => !priorIds.has(id));
  if (addedIds.length === 0) return true;

  const planIds =
    selection.studyPlanId !== null
      ? [selection.studyPlanId]
      : await listCurrentStudyPlanIdsForDegree(
          selection.institutionId,
          selection.degreeId,
          tx,
        );
  return verifyCoursesAccreditedForStudyPlans(
    selection.institutionId,
    planIds,
    addedIds,
    tx,
  );
}

/**
 * Reads a student's academic context after authorizing a `UserResource` read
 * action against the database row (never from request parameters).
 *
 * For `student.screening.read`, any tampered or nonexistent `contextId` or
 * foreign `ownerUserId` is denied with `forbidden` without leaking existence.
 */
export async function getStudentContextForAction(
  actor: Actor,
  action: StudentContextReadAction,
  target: StudentContextTarget = {},
  now: Date = new Date(),
): Promise<GetStudentContextResult> {
  if (actor.kind !== "user") {
    return { ok: false, error: "unauthenticated" };
  }
  if (
    target.contextId !== undefined &&
    !contextIdSchema.safeParse(target.contextId).success
  ) {
    return { ok: false, error: "invalid" };
  }
  if (target.ownerUserId !== undefined && target.ownerUserId !== actor.userId) {
    const decision = authorize(
      actor,
      action,
      { kind: "user", ownerUserId: target.ownerUserId, institutionId: null },
      now,
    );
    return {
      ok: false,
      error: decision.allowed ? "forbidden" : decision.reason,
    };
  }

  const db = getDb();
  let row: StudentContextRecord | undefined;

  if (target.contextId !== undefined) {
    [row] = await db
      .select()
      .from(studentContext)
      .where(eq(studentContext.id, target.contextId));
    if (!row) {
      return action === "student.screening.read" ||
        action === "student.analysis.manage"
        ? { ok: false, error: "forbidden" }
        : canAuthorizeBlankOwnContext(actor, action, now)
          ? { ok: true, context: null }
          : { ok: false, error: "forbidden" };
    }
  } else {
    [row] = await db
      .select()
      .from(studentContext)
      .where(eq(studentContext.userId, actor.userId));
  }

  if (row) {
    const decision = authorize(actor, action, resourceFromRow(row), now);
    if (!decision.allowed) return { ok: false, error: decision.reason };
    return { ok: true, context: row };
  }

  if (!canAuthorizeBlankOwnContext(actor, action, now)) {
    return { ok: false, error: "forbidden" };
  }

  return { ok: true, context: null };
}

/**
 * Reads a student's academic context after authorizing `student.context.manage`
 * against a `UserResource` built strictly from the database row (never from
 * request parameters).
 */
export async function getStudentContext(
  actor: Actor,
  target: StudentContextTarget = {},
  now: Date = new Date(),
): Promise<GetStudentContextResult> {
  return getStudentContextForAction(
    actor,
    "student.context.manage",
    target,
    now,
  );
}

/**
 * Creates or updates the authenticated student's own academic context.
 *
 * Authorization checks:
 * 1. If targeting an explicit `contextId`, loads that row from DB and checks
 *    `authorize(actor, "student.context.manage", dbRowResource)` first so a
 *    tampered `contextId` never grants access to another student's context.
 * 2. If the actor already owns a row, authorizes against that DB row.
 * 3. Validates the academic selection against `@ea/institutions` and `@ea/catalog`
 *    and authorizes `student.context.manage` against the DB-verified
 *    `institutionId` so institution-scoped students cannot cross institutions.
 */
export async function saveStudentContext(
  actor: Actor,
  input: unknown,
  target: { contextId?: string } = {},
  now: Date = new Date(),
): Promise<SaveStudentContextResult> {
  if (actor.kind !== "user") {
    return { ok: false, error: "unauthenticated" };
  }
  if (
    target.contextId !== undefined &&
    !contextIdSchema.safeParse(target.contextId).success
  ) {
    return { ok: false, error: "invalid" };
  }

  const db = getDb();

  // 1. Check existing target row from DB before even validating input, so
  // unauthorized actors receive `forbidden` on tampered context IDs.
  if (target.contextId !== undefined) {
    const [targetRow] = await db
      .select()
      .from(studentContext)
      .where(eq(studentContext.id, target.contextId));
    if (targetRow) {
      const targetDecision = authorize(
        actor,
        "student.context.manage",
        resourceFromRow(targetRow),
        now,
      );
      if (!targetDecision.allowed) {
        return { ok: false, error: targetDecision.reason };
      }
    } else if (!canManageBlankOwnContext(actor, now)) {
      return { ok: false, error: "forbidden" };
    }
  }

  // 2. Check actor's own existing row if any.
  const [existingOwn] = await db
    .select()
    .from(studentContext)
    .where(eq(studentContext.userId, actor.userId));
  if (existingOwn) {
    const ownDecision = authorize(
      actor,
      "student.context.manage",
      resourceFromRow(existingOwn),
      now,
    );
    if (!ownDecision.allowed) {
      return { ok: false, error: ownDecision.reason };
    }
    if (target.contextId !== undefined && target.contextId !== existingOwn.id) {
      return { ok: false, error: "forbidden" };
    }
  }

  // 3. Strict schema validation (rejects unknown fields like files/grades/ownerUserId).
  const parsed = studentContextInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "invalid" };
  }

  return db.transaction(async (tx) => {
    // 4. Verify academic references in institutions and catalog.
    const selection = await resolveAcademicSelection(
      {
        institutionId: parsed.data.institutionId,
        degreeId: parsed.data.degreeId,
        studyPlanId: parsed.data.studyPlanId,
        planCohortId: parsed.data.planCohortId,
      },
      tx,
    );
    if (!selection.valid) {
      return { ok: false, error: "reference" };
    }

    // 5. Authorize against the DB-verified institutionId before writing.
    const writeDecision = authorize(
      actor,
      "student.context.manage",
      {
        kind: "user",
        ownerUserId: actor.userId,
        institutionId: selection.institutionId,
      },
      now,
    );
    if (!writeDecision.allowed) {
      return { ok: false, error: writeDecision.reason };
    }

    const [current] = await tx
      .select()
      .from(studentContext)
      .where(eq(studentContext.userId, actor.userId))
      .for("update");

    if (current) {
      const currentDecision = authorize(
        actor,
        "student.context.manage",
        resourceFromRow(current),
        now,
      );
      if (!currentDecision.allowed) {
        return { ok: false, error: currentDecision.reason };
      }
      if (target.contextId !== undefined && target.contextId !== current.id) {
        return { ok: false, error: "forbidden" };
      }
    }

    if (parsed.data.expectedUpdatedAt !== undefined) {
      const expectedTime = new Date(parsed.data.expectedUpdatedAt).getTime();
      if (!current || current.updatedAt.getTime() !== expectedTime) {
        return { ok: false, error: "conflict" };
      }
    }

    if (
      !(await validateOriginCourses(
        selection,
        parsed.data.originCourseIds,
        current,
        tx,
      ))
    ) {
      return { ok: false, error: "reference" };
    }

    if (current) {
      const nextUpdatedAt =
        now.getTime() <= current.updatedAt.getTime()
          ? new Date(current.updatedAt.getTime() + 1)
          : now;
      const [updated] = await tx
        .update(studentContext)
        .set({
          institutionId: selection.institutionId,
          degreeId: selection.degreeId,
          studyPlanId: selection.studyPlanId,
          planCohortId: selection.planCohortId,
          academicYear: parsed.data.academicYear,
          period: parsed.data.period,
          languages: parsed.data.languages,
          originCourseIds: parsed.data.originCourseIds,
          updatedAt: nextUpdatedAt,
        })
        .where(eq(studentContext.id, current.id))
        .returning();
      if (!updated) throw new Error("student_context update returned no row");

      await recordAuditEvent(
        {
          actorUserId: actor.userId,
          action: "mobility.context_updated",
          subjectType: "student_context",
          subjectId: updated.id,
        },
        tx,
      );
      return { ok: true, context: updated, created: false };
    }

    const [created] = await tx
      .insert(studentContext)
      .values({
        userId: actor.userId,
        institutionId: selection.institutionId,
        degreeId: selection.degreeId,
        studyPlanId: selection.studyPlanId,
        planCohortId: selection.planCohortId,
        academicYear: parsed.data.academicYear,
        period: parsed.data.period,
        languages: parsed.data.languages,
        originCourseIds: parsed.data.originCourseIds,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: studentContext.userId })
      .returning();
    if (!created) return { ok: false, error: "conflict" };

    await recordAuditEvent(
      {
        actorUserId: actor.userId,
        action: "mobility.context_created",
        subjectType: "student_context",
        subjectId: created.id,
      },
      tx,
    );
    return { ok: true, context: created, created: true };
  });
}

/**
 * Updates ONLY `originCourseIds` on the authenticated student's existing
 * academic context (M6-13, #221).
 *
 * Invariants enforced atomically in a single transaction:
 * 1. Owner-only authorization via `authorize(actor, "student.context.manage", dbRowResource)`.
 * 2. Optimistic concurrency via `expectedUpdatedAt` against a `FOR UPDATE` row lock
 *    so concurrent profile or course edits in another screen never overwrite silently.
 * 3. Newly added courses must be accredited for the student's saved study plan
 *    (or current study plans of their saved degree when `studyPlanId` is null)
 *    with a current published edition; previously selected IDs already stored on
 *    the context remain allowed so unavailable legacy selections are preserved
 *    unless explicitly removed.
 * 4. Never modifies any profile field (`institutionId`, `degreeId`, `studyPlanId`,
 *    `planCohortId`, `academicYear`, `period`, `languages`).
 */
export async function saveStudentOriginCourses(
  actor: Actor,
  input: unknown,
  target: { contextId?: string } = {},
  now: Date = new Date(),
): Promise<SaveStudentContextResult> {
  if (actor.kind !== "user") {
    return { ok: false, error: "unauthenticated" };
  }
  if (
    target.contextId !== undefined &&
    !contextIdSchema.safeParse(target.contextId).success
  ) {
    return { ok: false, error: "invalid" };
  }

  const db = getDb();

  // 1. Check explicit target row from DB before validating input.
  if (target.contextId !== undefined) {
    const [targetRow] = await db
      .select()
      .from(studentContext)
      .where(eq(studentContext.id, target.contextId));
    if (targetRow) {
      const targetDecision = authorize(
        actor,
        "student.context.manage",
        resourceFromRow(targetRow),
        now,
      );
      if (!targetDecision.allowed) {
        return { ok: false, error: targetDecision.reason };
      }
    } else if (!canManageBlankOwnContext(actor, now)) {
      return { ok: false, error: "forbidden" };
    }
  }

  // 2. Check actor's own existing row before validating input.
  const [existingOwn] = await db
    .select()
    .from(studentContext)
    .where(eq(studentContext.userId, actor.userId));
  if (existingOwn) {
    const ownDecision = authorize(
      actor,
      "student.context.manage",
      resourceFromRow(existingOwn),
      now,
    );
    if (!ownDecision.allowed) {
      return { ok: false, error: ownDecision.reason };
    }
    if (target.contextId !== undefined && target.contextId !== existingOwn.id) {
      return { ok: false, error: "forbidden" };
    }
  } else if (!canManageBlankOwnContext(actor, now)) {
    return { ok: false, error: "forbidden" };
  }

  // 3. Strict schema validation (rejects profile fields, files, grades, ownerUserId).
  const parsed = studentOriginCoursesInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "invalid" };
  }

  const expectedTime = new Date(parsed.data.expectedUpdatedAt).getTime();

  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(studentContext)
      .where(eq(studentContext.userId, actor.userId))
      .for("update");

    if (!current) {
      return canManageBlankOwnContext(actor, now)
        ? { ok: false, error: "conflict" }
        : { ok: false, error: "forbidden" };
    }
    if (target.contextId !== undefined && target.contextId !== current.id) {
      return { ok: false, error: "forbidden" };
    }

    const writeDecision = authorize(
      actor,
      "student.context.manage",
      resourceFromRow(current),
      now,
    );
    if (!writeDecision.allowed) {
      return { ok: false, error: writeDecision.reason };
    }

    if (current.updatedAt.getTime() !== expectedTime) {
      return { ok: false, error: "conflict" };
    }

    if (
      !(await validateOriginCourses(
        current,
        parsed.data.originCourseIds,
        current,
        tx,
      ))
    ) {
      return { ok: false, error: "reference" };
    }

    const nextUpdatedAt =
      now.getTime() <= current.updatedAt.getTime()
        ? new Date(current.updatedAt.getTime() + 1)
        : now;

    const [updated] = await tx
      .update(studentContext)
      .set({
        originCourseIds: parsed.data.originCourseIds,
        updatedAt: nextUpdatedAt,
      })
      .where(eq(studentContext.id, current.id))
      .returning();
    if (!updated) throw new Error("student_context update returned no row");

    await recordAuditEvent(
      {
        actorUserId: actor.userId,
        action: "mobility.context_updated",
        subjectType: "student_context",
        subjectId: updated.id,
      },
      tx,
    );
    return { ok: true, context: updated, created: false };
  });
}

/**
 * Deletes the authenticated student's own academic context (self-deletion, I2-08).
 * Always constructs `UserResource` from the database row and checks
 * `authorize(actor, "student.context.manage", resource)` before deleting.
 */
export async function deleteStudentContext(
  actor: Actor,
  target: StudentContextTarget = {},
  now: Date = new Date(),
): Promise<DeleteStudentContextResult> {
  if (actor.kind !== "user") {
    return { ok: false, error: "unauthenticated" };
  }
  if (
    target.contextId !== undefined &&
    !contextIdSchema.safeParse(target.contextId).success
  ) {
    return { ok: false, error: "invalid" };
  }

  return getDb().transaction(async (tx) => {
    let row: StudentContextRecord | undefined;
    if (target.contextId !== undefined) {
      [row] = await tx
        .select()
        .from(studentContext)
        .where(eq(studentContext.id, target.contextId));
    } else {
      const ownerLookup = target.ownerUserId ?? actor.userId;
      [row] = await tx
        .select()
        .from(studentContext)
        .where(eq(studentContext.userId, ownerLookup));
    }

    if (row) {
      const decision = authorize(
        actor,
        "student.context.manage",
        resourceFromRow(row),
        now,
      );
      if (!decision.allowed) {
        return { ok: false, error: decision.reason };
      }

      await tx.delete(studentContext).where(eq(studentContext.id, row.id));
      await recordAuditEvent(
        {
          actorUserId: actor.userId,
          action: "mobility.context_deleted",
          subjectType: "student_context",
          subjectId: row.id,
        },
        tx,
      );
      return { ok: true, deleted: true, id: row.id };
    }

    if (target.ownerUserId && target.ownerUserId !== actor.userId) {
      const decision = authorize(
        actor,
        "student.context.manage",
        { kind: "user", ownerUserId: target.ownerUserId, institutionId: null },
        now,
      );
      return {
        ok: false,
        error: decision.allowed ? "forbidden" : decision.reason,
      };
    }

    if (!canManageBlankOwnContext(actor, now)) {
      return { ok: false, error: "forbidden" };
    }

    return { ok: true, deleted: false, id: null };
  });
}

/**
 * Internal core read helper for background jobs (such as `engine.analyze_destination`)
 * that already own an authorized analysis row pointing to `(contextId, ownerUserId)`.
 */
export async function getStudentContextByIdForOwner(
  contextId: string,
  ownerUserId: string,
  executor: Db | DbTransaction = getDb(),
): Promise<StudentContextRecord | null> {
  if (!contextIdSchema.safeParse(contextId).success || !ownerUserId.trim()) {
    return null;
  }
  const [row] = await executor
    .select()
    .from(studentContext)
    .where(
      and(
        eq(studentContext.id, contextId),
        eq(studentContext.userId, ownerUserId),
      ),
    )
    .limit(1);
  return row ?? null;
}
