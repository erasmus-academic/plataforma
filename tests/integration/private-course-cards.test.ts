import {
  createCourseDraft,
  listPublicEditions,
  publishCourseEdition,
  publishReviewedCapture,
  resolveCourse,
} from "@ea/catalog";
import { closeDb, getDb } from "@ea/db";
import { closeJobs, drain, enqueue } from "@ea/jobs";
import {
  CaptureReviewConflictError,
  extractCaptureWithConnector,
  getExtractionOrigin,
  getReviewDetail,
  listCaptureReviews,
  listCapturesForSource,
  listClosedPrivateCatalogues,
  listExtractionsForCapture,
  listFragmentsForExtractions,
  recordCaptureReview,
  sourceExtractJob,
} from "@ea/sources";
import { afterAll, expect, it } from "vitest";
import { createHandlers } from "../../apps/worker/src/handlers.ts";
import { privateCatalogueFixture } from "../fixtures/private-course-cards.ts";
import { closeSql, sql } from "./helpers.ts";

afterAll(async () => {
  await closeJobs();
  await closeDb();
  await closeSql();
});

it("keeps a replayed catalogue and its private evidence isolated from every publication entry", async () => {
  const { source, captureId } = await privateCatalogueFixture();
  const actor = "synthetic-team";
  // A decision recorded before the new profile ran must never cover a card.
  await recordCaptureReview({
    captureId,
    decision: "published",
    decidedBy: actor,
  });
  const before = await listCaptureReviews(captureId);
  const handlers = createHandlers();
  for (let attempt = 0; attempt < 2; attempt++) {
    await enqueue(sourceExtractJob, { captureId });
    await drain(handlers, { pollIntervalMs: 25 });
  }
  const runs = await listExtractionsForCapture(captureId);
  expect(runs).toHaveLength(1);
  expect(await listCapturesForSource(source.id)).toHaveLength(1);
  const extraction = runs[0];
  if (!extraction) throw new Error("Missing catalogue extraction");
  const extractionId = extraction.id;
  expect(runs[0]?.qualityReport.privateCourseCatalogue).toBe(true);
  expect(runs[0]?.piiBreakdown).toMatchObject({
    metadata: 1,
    sections: 2,
    inlineZones: 2,
  });
  expect(await listFragmentsForExtractions([extractionId])).toEqual([]);
  expect(
    await getDb().transaction((tx) =>
      getExtractionOrigin(extractionId, tx, { checkReview: true }),
    ),
  ).toBeNull();
  const index = await getReviewDetail(captureId);
  expect((await listClosedPrivateCatalogues()).map((c) => c.id)).toContain(
    captureId,
  );
  expect(index?.cards).toEqual([
    { code: "X-SYN-A", title: "Taller I" },
    { code: "X-SYN-B", title: "Taller II" },
  ]);
  expect(index?.card).toBeNull();
  const a = (await getReviewDetail(captureId, "X-SYN-A"))?.card;
  const b = (await getReviewDetail(captureId, "X-SYN-B"))?.card;
  expect(a?.quotes).toEqual(
    expect.arrayContaining([
      { field: "code", page: 13, text: "SUBJECT CODE X-SYN-A" },
      { field: "contents", page: 14, text: "Contenido exclusivo alfa." },
    ]),
  );
  expect(b?.quotes).toEqual(
    expect.arrayContaining([
      { field: "code", page: 14, text: "SUBJECT CODE X-SYN-B" },
      { field: "contents", page: 14, text: "COURSE DESCRIPTION: NA." },
    ]),
  );
  expect(a?.quality.needsReview).toBe(false);
  expect(b?.quality.doubtfulFields).toEqual(
    expect.arrayContaining([
      { field: "credits", reason: "credit_range" },
      { field: "contents", reason: "placeholder" },
    ]),
  );
  expect(a?.quality.missingFields).toContain("languages");
  expect(JSON.stringify([a, b, index])).not.toContain("FICTICIO");
  expect(JSON.stringify(b)).not.toContain("alfa");
  expect(await getReviewDetail(captureId, "X-SYN-C")).toBeNull();
  expect(await listCaptureReviews(captureId)).toEqual(before);
  for (const extra of [{}, { expectedExtractionId: extractionId }]) {
    await expect(
      recordCaptureReview({
        captureId,
        decision: "published",
        decidedBy: actor,
        ...extra,
      }),
    ).rejects.toBeInstanceOf(CaptureReviewConflictError);
  }
  const publication = {
    captureId,
    extractionId,
    academicYear: "2026-27",
    periodNormalized: "desconocido",
  } as const;
  await expect(
    publishReviewedCapture(publication, actor),
  ).rejects.toMatchObject({ reason: "extraction_invalid" });
  const course = await resolveCourse(
    { institutionId: source.institutionId, code: "X-SYN-A", title: "Taller I" },
    actor,
  );
  await expect(
    createCourseDraft(
      { ...publication, courseId: course.id, fieldFragmentRefs: {} },
      actor,
    ),
  ).rejects.toMatchObject({ reason: "extraction_invalid" });
  // Even a pre-existing draft must be checked again at publication.
  const {
    rows: [draft],
  } = await sql().query<{ id: string }>(
    `insert into catalog.course_edition
    (course_id, academic_year, extraction_id, credits_value, credits_system, period_normalized, field_fragment_refs, languages)
    values ($1, '2026-27', $2, 3, 'ECTS', 'desconocido', '{}', ARRAY[]::text[]) returning id`,
    [course.id, extractionId],
  );
  if (!draft) throw new Error("Missing fixture draft");
  await expect(publishCourseEdition(draft.id, actor)).rejects.toMatchObject({
    reason: "extraction_invalid",
  });
  expect(
    await listPublicEditions({ institutionId: source.institutionId }),
  ).toEqual([]);
  expect(await listCaptureReviews(captureId)).toEqual(before);
});

it("stores one extraction, one automatic review and one set of cards during simultaneous retries", async () => {
  const { captureId } = await privateCatalogueFixture();
  const results = await Promise.all([
    extractCaptureWithConnector(captureId),
    extractCaptureWithConnector(captureId),
  ]);
  expect(results.map((r) => r.reused).sort()).toEqual([false, true]);
  expect(await listExtractionsForCapture(captureId)).toHaveLength(1);
  expect(await listCaptureReviews(captureId)).toHaveLength(1);
  expect((await getReviewDetail(captureId))?.cards).toHaveLength(2);
});
