import { type Db, type DbTransaction, getDb } from "@ea/db";
import { and, asc, desc, eq, exists, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { course, courseEdition, planCourse } from "./schema.ts";

export type EditionRecord = typeof courseEdition.$inferSelect;
export type EditionFilter = (
  | { courseId: string }
  | { institutionId: string }
  | { studyPlanId: string }
) & { academicYear?: string };

function selectEditions(
  filter: EditionFilter,
  current: boolean,
  db: Db | DbTransaction = getDb(),
) {
  const successor = alias(courseEdition, "successor");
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
  return db
    .select({ edition: courseEdition })
    .from(courseEdition)
    .innerJoin(course, eq(courseEdition.courseId, course.id))
    .where(
      and(
        scope,
        eq(courseEdition.status, "published"),
        filter.academicYear
          ? eq(courseEdition.academicYear, filter.academicYear)
          : undefined,
        current
          ? notExists(
              db
                .select({ id: successor.id })
                .from(successor)
                .where(eq(successor.supersedesEditionId, courseEdition.id)),
            )
          : undefined,
      ),
    );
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
