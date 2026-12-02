import { type Db, type DbTransaction, getDb } from "@ea/db";
import { listPublicGuideOrigins } from "@ea/sources";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  notExists,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { course, courseEdition, planCourse } from "./schema.ts";
import type { Period } from "./validation.ts";

export type EditionRecord = typeof courseEdition.$inferSelect;
export type ScreeningCourseEdition = {
  editionId: string;
  courseId: string;
  institutionId: string;
  code: string;
  title: string;
  academicYear: string;
  creditsValue: string;
  creditsSystem: string;
  periodRaw: string | null;
  periodNormalized: Period;
  languages: string[];
  hasContents: boolean;
  hasLearningOutcomes: boolean;
};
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

export type EditionSnapshotRecord = {
  editionId: string;
  courseId: string;
  institutionId: string;
  code: string;
  title: string;
  academicYear: string;
  creditsValue: string;
  creditsSystem: string;
  periodRaw: string | null;
  periodNormalized: EditionRecord["periodNormalized"];
  languages: string[];
  extractionId: string;
  status: EditionRecord["status"];
  publishedAt: Date | null;
  sourceUrl: string | null;
  capturedAt: Date | null;
  fieldFragmentRefs: EditionRecord["fieldFragmentRefs"];
};

/**
 * Fetches exact course editions by ID with their course identity and public
 * guide provenance (URL and capture timestamp) for immutable proposal
 * snapshots (I2-10).
 */
export async function listEditionSnapshotsByIds(
  editionIds: readonly string[],
  executor: Db | DbTransaction = getDb(),
): Promise<EditionSnapshotRecord[]> {
  const uniqueIds = [...new Set(editionIds)];
  if (uniqueIds.length === 0) return [];
  const rows = await executor
    .select({
      edition: courseEdition,
      courseId: course.id,
      institutionId: course.institutionId,
      code: course.code,
      courseTitle: course.title,
    })
    .from(courseEdition)
    .innerJoin(course, eq(courseEdition.courseId, course.id))
    .where(inArray(courseEdition.id, uniqueIds))
    .orderBy(asc(courseEdition.id));

  const origins = await listPublicGuideOrigins(
    [...new Set(rows.map((r) => r.edition.extractionId))],
    executor,
  );

  return rows.map((row) => {
    const origin = origins.get(row.edition.extractionId);
    return {
      editionId: row.edition.id,
      courseId: row.courseId,
      institutionId: row.institutionId,
      code: row.code,
      title: origin?.title ?? row.courseTitle,
      academicYear: row.edition.academicYear,
      creditsValue: row.edition.creditsValue,
      creditsSystem: row.edition.creditsSystem,
      periodRaw: row.edition.periodRaw,
      periodNormalized: row.edition.periodNormalized,
      languages: row.edition.languages,
      extractionId: row.edition.extractionId,
      status: row.edition.status,
      publishedAt: row.edition.publishedAt,
      sourceUrl: origin?.sourceUrl ?? null,
      capturedAt: origin?.capturedAt ?? null,
      fieldFragmentRefs: row.edition.fieldFragmentRefs,
    };
  });
}

/**
 * Batch-reads current published editions (I1-08 definition: published without
 * successor) for a list of institutions using a lightweight screening
 * projection without returning full guide texts.
 */
export async function listCurrentEditionsForInstitutions(
  institutionIds: readonly string[],
  options: { academicYear?: string } = {},
  executor: Db | DbTransaction = getDb(),
): Promise<ScreeningCourseEdition[]> {
  const uniqueIds = [...new Set(institutionIds)];
  if (uniqueIds.length === 0) return [];

  return executor
    .select({
      editionId: courseEdition.id,
      courseId: course.id,
      institutionId: course.institutionId,
      code: course.code,
      title: course.title,
      academicYear: courseEdition.academicYear,
      creditsValue: courseEdition.creditsValue,
      creditsSystem: courseEdition.creditsSystem,
      periodRaw: courseEdition.periodRaw,
      periodNormalized: courseEdition.periodNormalized,
      languages: courseEdition.languages,
      hasContents: sql<boolean>`btrim(coalesce(${courseEdition.contents}, '')) <> ''`,
      hasLearningOutcomes: sql<boolean>`btrim(coalesce(${courseEdition.learningOutcomes}, '')) <> ''`,
    })
    .from(courseEdition)
    .innerJoin(course, eq(courseEdition.courseId, course.id))
    .where(
      and(
        inArray(course.institutionId, uniqueIds),
        isCurrentEdition(executor),
        options.academicYear
          ? eq(courseEdition.academicYear, options.academicYear)
          : undefined,
      ),
    )
    .orderBy(
      asc(course.institutionId),
      asc(course.code),
      asc(course.id),
      desc(courseEdition.academicYear),
      desc(courseEdition.id),
    );
}

export type AnalysisCourseEdition = {
  editionId: string;
  courseId: string;
  institutionId: string;
  code: string;
  title: string;
  academicYear: string;
  creditsValue: string;
  creditsSystem: string;
  periodRaw: string | null;
  periodNormalized: Period;
  languages: string[];
  contents: string | null;
  learningOutcomes: string | null;
  extractionId: string;
  fieldFragmentRefs: EditionRecord["fieldFragmentRefs"];
  sourceUrl: string | null;
};

/**
 * Batch-reads current published editions (I1-08 definition: published without
 * successor) for one institution with academic contents, learning outcomes,
 * and batched public origin metadata for `@ea/engine` analysis (I2-06a).
 */
export async function listCurrentAnalysisEditions(
  filter: {
    institutionId: string;
    academicYear?: string;
    courseIds?: readonly string[];
  },
  executor: Db | DbTransaction = getDb(),
): Promise<AnalysisCourseEdition[]> {
  const uniqueCourseIds =
    filter.courseIds !== undefined ? [...new Set(filter.courseIds)] : undefined;
  if (uniqueCourseIds !== undefined && uniqueCourseIds.length === 0) {
    return [];
  }

  const rows = await executor
    .select({
      edition: courseEdition,
      courseId: course.id,
      institutionId: course.institutionId,
      code: course.code,
      courseTitle: course.title,
    })
    .from(courseEdition)
    .innerJoin(course, eq(courseEdition.courseId, course.id))
    .where(
      and(
        eq(course.institutionId, filter.institutionId),
        isCurrentEdition(executor),
        filter.academicYear
          ? eq(courseEdition.academicYear, filter.academicYear)
          : undefined,
        uniqueCourseIds
          ? inArray(courseEdition.courseId, uniqueCourseIds)
          : undefined,
      ),
    )
    .orderBy(
      asc(course.code),
      asc(course.id),
      desc(courseEdition.academicYear),
      desc(courseEdition.id),
    );

  const origins = await listPublicGuideOrigins(
    [...new Set(rows.map((row) => row.edition.extractionId))],
    executor,
  );

  return rows.map((row) => {
    const origin = origins.get(row.edition.extractionId);
    return {
      editionId: row.edition.id,
      courseId: row.courseId,
      institutionId: row.institutionId,
      code: row.code,
      title: origin?.title ?? row.courseTitle,
      academicYear: row.edition.academicYear,
      creditsValue: row.edition.creditsValue,
      creditsSystem: row.edition.creditsSystem,
      periodRaw: row.edition.periodRaw,
      periodNormalized: row.edition.periodNormalized,
      languages: [...row.edition.languages],
      contents: row.edition.contents,
      learningOutcomes: row.edition.learningOutcomes,
      extractionId: row.edition.extractionId,
      fieldFragmentRefs: row.edition.fieldFragmentRefs,
      sourceUrl: origin?.sourceUrl ?? null,
    };
  });
}
