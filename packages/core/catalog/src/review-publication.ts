import { getDb } from "@ea/db";
import {
  assertHttpUrl,
  getExtractionOrigin,
  listFragmentsForExtraction,
  recordCaptureReview,
} from "@ea/sources";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  createCourseDraft,
  type PublishCourseEditionHooks,
  publishCourseEdition,
} from "./editions.ts";
import { associatePlanCourse, resolveCourse } from "./registry.ts";
import { planCourse } from "./schema.ts";
import {
  academicYear,
  CatalogError,
  type FieldFragmentRefs,
  id,
  period,
} from "./validation.ts";

const publication = z.object({
  captureId: id,
  extractionId: id,
  academicYear,
  periodNormalized: period,
  studyPlanId: id.optional(),
});

/** Called after team.catalog.publish is authorized. All writes and their
 * audit events commit together, including the source's terminal decision. */
export async function publishReviewedCapture(
  input: z.input<typeof publication>,
  actorUserId: string,
  hooks?: PublishCourseEditionHooks,
) {
  const values = publication.parse(input);
  return getDb().transaction(async (tx) => {
    const origin = await getExtractionOrigin(values.extractionId, tx);
    if (!origin || origin.captureId !== values.captureId) {
      throw new CatalogError("extraction_invalid");
    }
    const { code, title } = origin.extraction.extractedFields;
    if (!code?.trim() || !title?.trim()) {
      throw new CatalogError("extraction_invalid");
    }
    assertHttpUrl(origin.sourceUrl);

    await recordCaptureReview(
      {
        captureId: values.captureId,
        decision: "published",
        decidedBy: actorUserId,
        expectedExtractionId: values.extractionId,
      },
      tx,
    );

    const course = await resolveCourse(
      {
        institutionId: origin.institutionId,
        code,
        title,
      },
      actorUserId,
      tx,
    );

    const fieldFragmentRefs: FieldFragmentRefs = {};
    for (const { id, field } of await listFragmentsForExtraction(
      values.extractionId,
      tx,
    )) {
      if (field === "section") continue;
      const refs = fieldFragmentRefs[field] ?? [];
      refs.push(id);
      fieldFragmentRefs[field] = refs;
    }
    const draft = await createCourseDraft(
      {
        courseId: course.id,
        extractionId: values.extractionId,
        academicYear: values.academicYear,
        periodNormalized: values.periodNormalized,
        fieldFragmentRefs,
      },
      actorUserId,
      tx,
    );
    const result = await publishCourseEdition(draft.id, actorUserId, tx, hooks);

    if (values.studyPlanId) {
      const [association] = await tx
        .select({ id: planCourse.id })
        .from(planCourse)
        .where(
          and(
            eq(planCourse.studyPlanId, values.studyPlanId),
            eq(planCourse.courseId, course.id),
          ),
        );
      if (!association) {
        await associatePlanCourse(
          {
            studyPlanId: values.studyPlanId,
            courseId: course.id,
          },
          actorUserId,
          tx,
        );
      }
    }
    return result;
  });
}
