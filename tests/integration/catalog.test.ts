import { createHash, randomUUID } from "node:crypto";
import {
  associatePlanCourse,
  createCourseDraft,
  type FieldFragmentRefs,
  listCurrentEditions,
  listEditionHistory,
  listPlanCourses,
  publishCourseEdition,
  resolveCourse,
} from "@ea/catalog";
import { closeDb } from "@ea/db";
import { type EntryKind, saveEntry } from "@ea/institutions";
import {
  type ConnectorExtractionProfile,
  extractCapture,
  recordCaptureReview,
  registerSource,
} from "@ea/sources";
import { afterAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

const actor = "synthetic-catalog-reviewer";
const quote = {
  sourceUrl: "https://example.test",
  sourceQuote: "Synthetic institutional record.",
};
const code = "CAT-01";
const title = "Synthetic academic guide";
const academicYear = "2026-27";
const profile: ConnectorExtractionProfile = {
  profileId: "synthetic-catalog",
  version: "1",
  format: "html",
  fields: {
    code: [{ labelPattern: /^Code$/ }],
    title: [{ selector: "h1" }],
    credits: [{ labelPattern: /^Credits$/ }],
    period: [{ labelPattern: /^Period$/ }],
    languages: [{ labelPattern: /^Language$/ }],
    contents: [{ selector: "#contents" }],
    learningOutcomes: [{ selector: "#outcomes" }],
  },
};

async function save(kind: EntryKind, values: object) {
  const result = await saveEntry(kind, null, { ...values, ...quote }, actor);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

async function institution() {
  return save("institution", {
    code: randomUUID(),
    name: "Synthetic institution",
    country: "Synthetic country",
    website: quote.sourceUrl,
  });
}

async function setupCourse() {
  const institutionId = await institution();
  const course = await resolveCourse({ institutionId, code, title }, actor);
  const source = await registerSource({
    institutionId,
    url: `https://example.test/synthetic/${course.id}`,
    kind: "html",
    connector: profile.profileId,
  });
  return { course, source };
}

async function guide(
  fixture: Awaited<ReturnType<typeof setupCourse>>,
  credits: string,
  { review = true, capturedAt = new Date() } = {},
) {
  const bytes = Buffer.from(
    `<h1>${title}</h1><p>Code: ${code}</p><p>Credits: ${credits}</p>
    <p>Period: First term</p><p>Language: English</p>
    <p id="contents">Synthetic contents.</p><p id="outcomes">Synthetic outcomes.</p>`,
  );
  const captureId = randomUUID();
  await sql().query(
    `INSERT INTO sources.capture (id, source_id, source_url, status, content_type, file_key, captured_at)
     VALUES ($1, $2, $3, 'downloaded', 'text/html', $4, $5)`,
    [
      captureId,
      fixture.source.id,
      fixture.source.url,
      // A valid content key: the retention purge parses it.
      `captures/${createHash("sha256").update(randomUUID()).digest("hex")}`,
      capturedAt,
    ],
  );
  const extracted = await extractCapture({
    captureId,
    profile,
    files: {
      get: async () => bytes,
      put: async () => {
        throw new Error("Unexpected file write");
      },
      exists: async () => true,
    },
  });
  if (review)
    await recordCaptureReview({
      captureId,
      decision: "published",
      decidedBy: actor,
    });
  const fieldFragmentRefs: FieldFragmentRefs = {};
  for (const fragment of extracted.fragments) {
    if (fragment.field === "section") continue;
    const ids = fieldFragmentRefs[fragment.field];
    if (ids) ids.push(fragment.id);
    else fieldFragmentRefs[fragment.field] = [fragment.id];
  }
  return {
    captureId,
    input: {
      courseId: fixture.course.id,
      academicYear,
      extractionId: extracted.extraction.id,
      fieldFragmentRefs,
      periodNormalized: "S1" as const,
    },
  };
}

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("academic catalog", () => {
  it("uses the same issuer-and-code identity for both origin and destination", async () => {
    const { course } = await setupCourse();
    const otherIssuer = await institution();
    const [existing, other] = await Promise.all([
      resolveCourse(
        { institutionId: course.institutionId, code, title: "New title" },
        actor,
      ),
      resolveCourse({ institutionId: otherIssuer, code, title }, actor),
    ]);
    expect(existing).toEqual(course);
    expect(other.id).not.toBe(course.id);
    await expect(
      sql().query(
        "INSERT INTO catalog.course (institution_id, code, title) VALUES ($1, $2, $3)",
        [course.institutionId, code, title],
      ),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      resolveCourse({ institutionId: randomUUID(), code, title }, actor),
    ).rejects.toMatchObject({ reason: "institution_missing" });
  });

  it("publishes exactly one successor for simultaneous drafts from a new capture", async () => {
    const fixture = await setupCourse();
    const first = await guide(fixture, "1,1 ECTS", {
      capturedAt: new Date("2026-01-01"),
    });
    const draft = await createCourseDraft(first.input, actor);
    expect(draft).toMatchObject({
      creditsValue: "1.1",
      creditsSystem: "ECTS",
      status: "draft",
      periodRaw: "First term",
      periodNormalized: "S1",
      languages: ["English"],
      contents: "Synthetic contents.",
      learningOutcomes: "Synthetic outcomes.",
    });
    expect(await listCurrentEditions({ courseId: fixture.course.id })).toEqual(
      [],
    );
    const initial = (await publishCourseEdition(draft.id, actor)).edition;

    await expect(publishCourseEdition(initial.id, actor)).rejects.toMatchObject(
      { reason: "edition_published" },
    );
    for (const [statement, args] of [
      [
        "UPDATE catalog.course_edition SET status = 'draft' WHERE id = $1",
        [initial.id],
      ],
      ["DELETE FROM catalog.course_edition WHERE id = $1", [initial.id]],
      ["TRUNCATE catalog.course_edition CASCADE", []],
    ] as const) {
      await expect(sql().query(statement, [...args])).rejects.toMatchObject({
        code: "42501",
      });
    }

    const second = await guide(fixture, "4,35 hp", {
      capturedAt: new Date("2026-02-01"),
    });
    const drafts = await Promise.all([
      createCourseDraft(second.input, actor),
      createCourseDraft(second.input, actor),
    ]);
    const published = await Promise.all(
      drafts.map(({ id }) => publishCourseEdition(id, actor)),
    );
    expect(published.map(({ changed }) => changed).sort()).toEqual([
      false,
      true,
    ]);
    const current = published[0].edition;
    expect(published[1].edition).toEqual(current);
    expect(current).toMatchObject({
      creditsValue: "4.35",
      creditsSystem: "hp",
      supersedesEditionId: initial.id,
      publishedAt: expect.any(Date),
      publishedBy: actor,
      status: "published",
    });
    const stale = await createCourseDraft(first.input, actor);
    await expect(publishCourseEdition(stale.id, actor)).rejects.toMatchObject({
      reason: "capture_not_newer",
    });
    expect(
      await listCurrentEditions({
        institutionId: fixture.course.institutionId,
        academicYear,
      }),
    ).toEqual([current]);
    expect(await listEditionHistory({ courseId: fixture.course.id })).toEqual([
      current,
      initial,
    ]);

    // Test the database constraints independently of the service lock.
    const update = `UPDATE catalog.course_edition
      SET status = 'published', supersedes_edition_id = $1, published_at = now(), published_by = $2
      WHERE id = $3`;
    const secondRoot = await createCourseDraft(second.input, actor);
    await expect(
      sql().query(update, [null, actor, secondRoot.id]),
    ).rejects.toMatchObject({ code: "23505" });
    const otherYear = await createCourseDraft(
      { ...second.input, academicYear: "2027-28" },
      actor,
    );
    await expect(
      sql().query(update, [current.id, actor, otherYear.id]),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      sql().query(update, [secondRoot.id, actor, stale.id]),
    ).rejects.toMatchObject({ code: "23514" });

    const results = await Promise.allSettled(
      [secondRoot, stale].map(({ id }) =>
        sql().query(update, [current.id, actor, id]),
      ),
    );
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(
      1,
    );
    expect(results).toContainEqual({
      status: "rejected",
      reason: expect.objectContaining({ code: "23505" }),
    });
    expect(
      await listCurrentEditions({ courseId: fixture.course.id }),
    ).toHaveLength(1);
  });

  it("requires cited fragments from the exact extraction and a valid capture review", async () => {
    const fixture = await setupCourse();
    const first = await guide(fixture, "1.1 ECTS", { review: false });
    const second = await guide(fixture, "4.35 hp");
    const { input } = first;
    await expect(
      createCourseDraft({ ...input, extractionId: randomUUID() }, actor),
    ).rejects.toMatchObject({ reason: "extraction_invalid" });
    for (const refs of [
      { ...input.fieldFragmentRefs, credits: [randomUUID()] },
      {
        ...input.fieldFragmentRefs,
        credits: second.input.fieldFragmentRefs.credits,
      },
      { ...input.fieldFragmentRefs, credits: input.fieldFragmentRefs.title },
      { code: input.fieldFragmentRefs.code },
    ]) {
      await expect(
        createCourseDraft({ ...input, fieldFragmentRefs: refs }, actor),
      ).rejects.toMatchObject({ reason: "fragment_invalid" });
    }
    const draft = await createCourseDraft(input, actor);
    await expect(publishCourseEdition(draft.id, actor)).rejects.toMatchObject({
      reason: "extraction_unreviewed",
    });
    await recordCaptureReview({
      captureId: first.captureId,
      decision: "published",
      decidedBy: actor,
    });
    await recordCaptureReview({
      captureId: first.captureId,
      decision: "rejected",
      decidedBy: actor,
    });
    await expect(publishCourseEdition(draft.id, actor)).rejects.toMatchObject({
      reason: "extraction_unreviewed",
    });
    expect(await listCurrentEditions({ courseId: fixture.course.id })).toEqual(
      [],
    );
  });

  it("associates a plan version, queries its catalog and rolls back when auditing fails", async () => {
    const fixture = await setupCourse();
    const degreeId = await save("degree", {
      institutionId: fixture.course.institutionId,
      name: "Synthetic degree",
      level: "Synthetic level",
    });
    const studyPlanId = await save("studyPlan", {
      degreeId,
      code: "PLAN-01",
      validFrom: "2026-01-01",
    });
    const values = {
      studyPlanId,
      courseId: fixture.course.id,
      yearOfStudy: 2,
      character: "Synthetic character",
      credits: { value: "4.35", system: "hp" },
    };
    const invalidActor = "synthetic-invalid@example.test";
    await expect(associatePlanCourse(values, invalidActor)).rejects.toThrow(
      "audit: actorUserId",
    );
    expect(await listPlanCourses(studyPlanId)).toEqual([]);
    const link = await associatePlanCourse(values, actor);
    expect(await associatePlanCourse(values, actor)).toEqual(link);
    await expect(
      associatePlanCourse({ ...values, yearOfStudy: 3 }, actor),
    ).rejects.toMatchObject({ reason: "plan_course_conflict" });
    expect(link).toMatchObject({
      creditsValue: "4.35",
      creditsSystem: "hp",
      yearOfStudy: 2,
    });
    expect(await listPlanCourses(studyPlanId)).toEqual([
      { association: link, course: fixture.course },
    ]);

    const { input } = await guide(fixture, "1.1 ECTS");
    const draft = await createCourseDraft(input, actor);
    await expect(publishCourseEdition(draft.id, invalidActor)).rejects.toThrow(
      "audit: actorUserId",
    );
    expect(await listCurrentEditions({ studyPlanId })).toEqual([]);
    const { edition } = await publishCourseEdition(draft.id, actor);
    expect(await listCurrentEditions({ studyPlanId })).toEqual([edition]);
    expect(await listEditionHistory({ studyPlanId })).toEqual([edition]);
    const { rows } = await sql().query(
      "SELECT action, metadata FROM audit.event WHERE subject_id = ANY($1) ORDER BY action",
      [[link.id, draft.id]],
    );
    expect(rows).toEqual([
      {
        action: "catalog.edition_drafted",
        metadata: {
          courseId: fixture.course.id,
          extractionId: draft.extractionId,
        },
      },
      {
        action: "catalog.edition_published",
        metadata: {
          courseId: fixture.course.id,
          extractionId: draft.extractionId,
          supersedesEditionId: null,
        },
      },
      {
        action: "catalog.plan_course_associated",
        metadata: { studyPlanId, courseId: fixture.course.id },
      },
    ]);
  });
});
