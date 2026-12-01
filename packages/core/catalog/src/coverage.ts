import { getDb } from "@ea/db";
import { listPublicInstitutions, listStudyPlanLabels } from "@ea/institutions";
import { listActiveSourceCounts, listCaptureCoverage } from "@ea/sources";
import { count, eq } from "drizzle-orm";
import { isCurrentEdition } from "./queries.ts";
import { course, courseEdition, planCourse } from "./schema.ts";

function zeroTotals() {
  return { expected: 0, downloaded: 0, inReview: 0, rejected: 0, published: 0 };
}

type Totals = ReturnType<typeof zeroTotals>;

function addCaptures(
  totals: Totals,
  captures: Pick<Totals, "downloaded" | "inReview" | "rejected">,
) {
  totals.downloaded += captures.downloaded;
  totals.inReview += captures.inReview;
  totals.rejected += captures.rejected;
}

function issuerCode(institutionId: string, code: string) {
  return `${institutionId}:${code}`;
}

export async function listReviewCoverage() {
  const db = getDb();
  const [institutions, plans, activeSources, captures, members, editions] =
    await Promise.all([
      listPublicInstitutions(),
      listStudyPlanLabels(),
      listActiveSourceCounts(),
      listCaptureCoverage(),
      db
        .select({
          studyPlanId: planCourse.studyPlanId,
          courseId: course.id,
          institutionId: course.institutionId,
          code: course.code,
        })
        .from(planCourse)
        .innerJoin(course, eq(planCourse.courseId, course.id)),
      db
        .select({
          courseId: course.id,
          institutionId: course.institutionId,
          total: count(),
        })
        .from(courseEdition)
        .innerJoin(course, eq(courseEdition.courseId, course.id))
        .where(isCurrentEdition(db))
        .groupBy(course.id, course.institutionId),
    ]);
  const institutionTotals = new Map(
    institutions.map((item) => [item.id, { ...item, ...zeroTotals() }]),
  );
  const planTotals = new Map(
    plans.map((item) => [item.id, { ...item, ...zeroTotals() }]),
  );
  const byCode = new Map<string, (typeof captures)[number]>();
  const byCourse = new Map<string, number>();
  for (const { institutionId, total } of activeSources) {
    const row = institutionTotals.get(institutionId);
    if (row) row.expected = total;
  }
  for (const item of captures) {
    const row = institutionTotals.get(item.institutionId);
    if (row) addCaptures(row, item);
    if (item.code) byCode.set(issuerCode(item.institutionId, item.code), item);
  }
  for (const { courseId, institutionId, total } of editions) {
    byCourse.set(courseId, total);
    const row = institutionTotals.get(institutionId);
    if (row) row.published += total;
  }
  for (const member of members) {
    const row = planTotals.get(member.studyPlanId);
    if (!row) continue;
    row.expected += 1;
    row.published += byCourse.get(member.courseId) ?? 0;
    const matched = byCode.get(issuerCode(member.institutionId, member.code));
    if (matched) addCaptures(row, matched);
  }
  return {
    institutions: [...institutionTotals.values()],
    plans: [...planTotals.values()],
  };
}
