import { type Db, type DbTransaction, getDb } from "@ea/db";
import { listPublicGuideOrigins } from "@ea/sources";
import { and, asc, desc, eq, exists, inArray, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { course, courseEdition, planCourse } from "./schema.ts";

export type EditionRecord = typeof courseEdition.$inferSelect;
export type EditionFilter = (
  | { courseId: string }
  | { institutionId: string }
  | { studyPlanId: string }
) & { academicYear?: string };

export function isCurrentEdition(db: Db | DbTransaction) {
  const successor = alias(courseEdition, "successor");
  return and(
    eq(courseEdition.status, "published"),
    notExists(
      db
        .select({ id: successor.id })
        .from(successor)
        .where(eq(successor.supersedesEditionId, courseEdition.id)),
    ),
  );
}

function editionConditions(
  db: Db | DbTransaction,
  filter: EditionFilter,
  current: boolean,
) {
  const scope =
    "courseId" in filter
      ? eq(courseEdition.courseId, filter.courseId)
      : "institutionId" in filter
        ? eq(course.institutionId, filter.institutionId)
        : exists(
            db
              .select({ id: planCourse.id })
              .from(planCourse)
              .where(
                and(
                  eq(planCourse.courseId, courseEdition.courseId),
                  eq(planCourse.studyPlanId, filter.studyPlanId),
                ),
              ),
          );
  return and(
    scope,
    current ? isCurrentEdition(db) : eq(courseEdition.status, "published"),
    filter.academicYear
      ? eq(courseEdition.academicYear, filter.academicYear)
      : undefined,
  );
}

function selectEditions(
  filter: EditionFilter,
  current: boolean,
  db: Db | DbTransaction = getDb(),
) {
  return db
    .select({ edition: courseEdition })
    .from(courseEdition)
    .innerJoin(course, eq(courseEdition.courseId, course.id))
    .where(editionConditions(db, filter, current));
}

/** Public edition fields only. An edition needs a valid original link to appear. */
export async function listPublicEditions(filter: EditionFilter) {
  const db = getDb();
  const rows = await db
    .select({
      code: course.code,
      creditsValue: courseEdition.creditsValue,
      creditsSystem: courseEdition.creditsSystem,
      periodRaw: courseEdition.periodRaw,
      periodNormalized: courseEdition.periodNormalized,
      languages: courseEdition.languages,
      extractionId: courseEdition.extractionId,
    })
    .from(courseEdition)
    .innerJoin(course, eq(courseEdition.courseId, course.id))
    .where(editionConditions(db, filter, true))
    .orderBy(
      asc(course.code),
      asc(course.id),
      desc(courseEdition.academicYear),
    );

  const origins = await listPublicGuideOrigins([
    ...new Set(rows.map(({ extractionId }) => extractionId)),
  ]);
  return rows.flatMap(({ extractionId, ...edition }) => {
    const origin = origins.get(extractionId);
    return origin ? [{ ...edition, ...origin }] : [];
  });
}

export async function currentEdition(
  courseId: string,
  academicYear: string,
  tx: DbTransaction,
) {
  const [row] = await selectEditions({ courseId, academicYear }, true, tx);
  return row?.edition ?? null;
}

export async function listCurrentEditions(
  filter: EditionFilter,
): Promise<EditionRecord[]> {
  const rows = await selectEditions(filter, true).orderBy(
    asc(course.code),
    asc(course.id),
    desc(courseEdition.academicYear),
  );
  return rows.map(({ edition }) => edition);
}

export async function listEditionHistory(
  filter: EditionFilter,
): Promise<EditionRecord[]> {
  const rows = await selectEditions(filter, false).orderBy(
    desc(courseEdition.publishedAt),
    desc(courseEdition.id),
  );
  return rows.map(({ edition }) => edition);
}

export async function listPlanCourses(studyPlanId: string) {
  return getDb()
    .select({ association: planCourse, course })
    .from(planCourse)
    .innerJoin(course, eq(planCourse.courseId, course.id))
    .where(eq(planCourse.studyPlanId, studyPlanId))
    .orderBy(asc(planCourse.yearOfStudy), asc(course.code));
}

/**
 * Verifies that every unique course ID in `courseIds` exists in `catalog.course`
 * and belongs to `institutionId`. Returns true immediately for an empty list.
 */
export async function verifyCoursesBelongToInstitution(
  institutionId: string,
  courseIds: readonly string[],
  executor: Db | DbTransaction = getDb(),
): Promise<boolean> {
  const uniqueIds = [...new Set(courseIds)];
  if (uniqueIds.length === 0) return true;
  const rows = await executor
    .select({ id: course.id })
    .from(course)
    .where(
      and(
        eq(course.institutionId, institutionId),
        inArray(course.id, uniqueIds),
      ),
    );
  return rows.length === uniqueIds.length;
}
