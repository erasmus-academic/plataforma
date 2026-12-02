import { createHash, randomUUID } from "node:crypto";
import {
  createCourseDraft,
  type FieldFragmentRefs,
  publishCourseEdition,
  resolveCourse,
} from "@ea/catalog";
import { closeDb } from "@ea/db";
import { type EntryKind, saveEntry, saveRule } from "@ea/institutions";
import {
  computeAnalysisFingerprint,
  findReusableAnalysis,
  getAnalysisMemory,
  listAnalysisDependencies,
  listInvalidationEvents,
  markAffectedAnalysesForReview,
  markCourseEditionSuperseded,
  markRuleVersionPublished,
  registerAnalysisMemory,
} from "@ea/memory";
import {
  type ConnectorExtractionProfile,
  extractCapture,
  recordCaptureReview,
  registerSource,
} from "@ea/sources";
import { afterAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

const actor = "synthetic-memory-actor";
const quote = {
  sourceUrl: "https://example.test/memory-fixture",
  sourceQuote: "Fuente institucional ficticia para pruebas de memoria.",
};

const catalogProfile: ConnectorExtractionProfile = {
  profileId: "synthetic-memory-catalog",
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

async function saveInstitutionalEntry(kind: EntryKind, values: object) {
  const result = await saveEntry(kind, null, { ...values, ...quote }, actor);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

async function createReviewedDraft(
  course: { id: string; institutionId: string; code: string; title: string },
  source: { id: string; url: string },
  credits: string,
  capturedAt: Date,
) {
  const bytes = Buffer.from(
    `<h1>${course.title}</h1><p>Code: ${course.code}</p><p>Credits: ${credits}</p>
    <p>Period: First term</p><p>Language: English</p>
    <p id="contents">Synthetic contents ${credits}.</p><p id="outcomes">Synthetic outcomes.</p>`,
  );
  const captureId = randomUUID();
  const fileKey = `captures/${createHash("sha256").update(captureId).digest("hex")}`;
  await sql().query(
    `INSERT INTO sources.capture (id, source_id, source_url, status, content_type, file_key, captured_at)
     VALUES ($1, $2, $3, 'downloaded', 'text/html', $4, $5)`,
    [captureId, source.id, source.url, fileKey, capturedAt],
  );
  const extracted = await extractCapture({
    captureId,
    profile: catalogProfile,
    files: {
      get: async () => bytes,
      put: async () => {
        throw new Error("Unexpected file write");
      },
      exists: async () => true,
    },
  });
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
  return createCourseDraft(
    {
      courseId: course.id,
      academicYear: "2026-27",
      extractionId: extracted.extraction.id,
      fieldFragmentRefs,
      periodNormalized: "S1",
    },
    actor,
  );
}

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("minimal analysis memory (I2-07)", () => {
  it("reuses a current complete analysis for identical fingerprints and refuses reuse when model versions change", async () => {
    const originInstitutionId = randomUUID();
    const destinationInstitutionId = randomUUID();
    const originEdition1 = randomUUID();
    const originEdition2 = randomUUID();
    const destEdition1 = randomUUID();
    const rule1 = randomUUID();
    const rule2 = randomUUID();
    const analysisId = randomUUID();

    const baseInputs = {
      originInstitutionId,
      destinationInstitutionId,
      academicYear: "2026-27",
      period: "S1" as const,
      originCourseEditionIds: [originEdition1, originEdition2],
      destinationCourseEditionIds: [destEdition1],
      ruleVersionIds: [rule1, rule2],
      similarityModelVersion: "multilingual-e5-small@1.0",
      llmModelVersion: "judge-model@2026-11",
      promptVersion: "prompt-v1",
      isPartial: false,
    };

    const registered = await registerAnalysisMemory({
      analysisId,
      ...baseInputs,
      actorUserId: actor,
    });
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;

    expect(registered.memory.analysisId).toBe(analysisId);
    expect(registered.memory.reviewStatus).toBe("current");
    expect(registered.memory.isPartial).toBe(false);
    expect(registered.dependencies).toHaveLength(5);

    // Duplicate registration of the same analysisId returns conflict.
    const duplicate = await registerAnalysisMemory({
      analysisId,
      ...baseInputs,
    });
    expect(duplicate).toEqual({ ok: false, error: "conflict" });

    // Reordered and duplicated arrays compute the exact same fingerprint and hit cache.
    const sameFingerprint = computeAnalysisFingerprint({
      ...baseInputs,
      originCourseEditionIds: [originEdition2, originEdition1, originEdition2],
      ruleVersionIds: [rule2, rule1, rule1],
    });
    const hit = await findReusableAnalysis({ fingerprint: sameFingerprint });
    expect(hit.reusable).toBe(true);
    expect(hit.analysis?.id).toBe(registered.memory.id);
    expect(hit.analysis?.analysisId).toBe(analysisId);

    // Changing similarityModelVersion, llmModelVersion or promptVersion prevents reuse.
    const newSimFingerprint = computeAnalysisFingerprint({
      ...baseInputs,
      similarityModelVersion: "multilingual-e5-small@2.0",
    });
    expect(
      await findReusableAnalysis({ fingerprint: newSimFingerprint }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "not_found",
    });

    const newLlmFingerprint = computeAnalysisFingerprint({
      ...baseInputs,
      llmModelVersion: "judge-model@2026-12",
    });
    expect(
      await findReusableAnalysis({ fingerprint: newLlmFingerprint }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "not_found",
    });

    const newPromptFingerprint = computeAnalysisFingerprint({
      ...baseInputs,
      promptVersion: "prompt-v2",
    });
    expect(
      await findReusableAnalysis({ fingerprint: newPromptFingerprint }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "not_found",
    });

    // Queries return stored record and deduplicated sorted dependencies.
    const fetched = await getAnalysisMemory(analysisId);
    expect(fetched?.id).toBe(registered.memory.id);

    const deps = await listAnalysisDependencies(analysisId);
    expect(deps.map((d) => `${d.dependencyKind}:${d.dependencyId}`)).toEqual([
      ...[originEdition1, originEdition2, destEdition1]
        .sort()
        .map((id) => `course_edition:${id}`),
      ...[rule1, rule2].sort().map((id) => `rule:${id}`),
    ]);

    // Audit trail records opaque IDs and scalar metadata only.
    const { rows: auditRows } = await sql().query(
      `SELECT action, subject_type, subject_id, actor_user_id, metadata
       FROM audit.event
       WHERE subject_id = $1`,
      [registered.memory.id],
    );
    expect(auditRows).toEqual([
      {
        action: "memory.analysis_registered",
        subject_type: "analysis_memory",
        subject_id: registered.memory.id,
        actor_user_id: actor,
        metadata: {
          analysisId,
          isPartial: false,
          dependencyCount: 5,
        },
      },
    ]);
  });

  it("never serves a partial analysis as complete (AR-12) while allowing explicit partial reuse", async () => {
    const originInstitutionId = randomUUID();
    const destinationInstitutionId = randomUUID();
    const originEdition = randomUUID();
    const destEdition = randomUUID();
    const ruleId = randomUUID();
    const partialAnalysisId = randomUUID();

    const sharedInputs = {
      originInstitutionId,
      destinationInstitutionId,
      academicYear: "2026-27",
      period: "S2" as const,
      originCourseEditionIds: [originEdition],
      destinationCourseEditionIds: [destEdition],
      ruleVersionIds: [ruleId],
      similarityModelVersion: "multilingual-e5-small@1.0",
    };

    const registeredPartial = await registerAnalysisMemory({
      analysisId: partialAnalysisId,
      ...sharedInputs,
      llmModelVersion: null,
      promptVersion: null,
      isPartial: true,
    });
    expect(registeredPartial.ok).toBe(true);
    if (!registeredPartial.ok) return;

    const partialFingerprint = registeredPartial.memory.inputFingerprint;
    const completeFingerprint = computeAnalysisFingerprint({
      ...sharedInputs,
      llmModelVersion: "judge-model@2026-11",
      promptVersion: "prompt-v1",
      isPartial: false,
    });
    expect(partialFingerprint).not.toBe(completeFingerprint);

    // 1. Complete lookup with the complete fingerprint misses cleanly.
    expect(
      await findReusableAnalysis({ fingerprint: completeFingerprint }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "not_found",
    });

    // 2. Even if queried directly with the partial analysis's own fingerprint,
    // requireComplete=true (default) MUST refuse to serve it as complete.
    expect(
      await findReusableAnalysis({ fingerprint: partialFingerprint }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "partial_only",
    });
    expect(
      await findReusableAnalysis({
        fingerprint: partialFingerprint,
        requireComplete: true,
      }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "partial_only",
    });

    // 3. Explicit AI-off mode lookup (requireComplete: false) can reuse the
    // matching current partial analysis.
    const partialHit = await findReusableAnalysis({
      fingerprint: partialFingerprint,
      requireComplete: false,
    });
    expect(partialHit.reusable).toBe(true);
    expect(partialHit.analysis?.analysisId).toBe(partialAnalysisId);
    expect(partialHit.analysis?.isPartial).toBe(true);

    // 4. Registering a complete analysis later succeeds independently and does
    // not cross-contaminate partial lookups.
    const completeAnalysisId = randomUUID();
    const registeredComplete = await registerAnalysisMemory({
      analysisId: completeAnalysisId,
      ...sharedInputs,
      llmModelVersion: "judge-model@2026-11",
      promptVersion: "prompt-v1",
      isPartial: false,
    });
    expect(registeredComplete.ok).toBe(true);

    const completeHit = await findReusableAnalysis({
      fingerprint: completeFingerprint,
      requireComplete: true,
    });
    expect(completeHit.reusable).toBe(true);
    expect(completeHit.analysis?.analysisId).toBe(completeAnalysisId);
    expect(completeHit.analysis?.isPartial).toBe(false);

    // Partial-mode lookup with the complete fingerprint never returns the complete row.
    expect(
      await findReusableAnalysis({
        fingerprint: completeFingerprint,
        requireComplete: false,
      }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "not_found",
    });
  });

  it("marks dependent analyses as needs_review idempotently on edition supersession and stops reuse", async () => {
    const originInstitutionId = randomUUID();
    const destinationInstitutionId = randomUUID();
    const editionV1 = randomUUID();
    const editionV2 = randomUUID();
    const unrelatedEdition = randomUUID();
    const destEdition = randomUUID();
    const ruleId = randomUUID();

    const analysisA = randomUUID();
    const analysisB = randomUUID();
    const analysisUnrelated = randomUUID();

    const regA = await registerAnalysisMemory({
      analysisId: analysisA,
      originInstitutionId,
      destinationInstitutionId,
      academicYear: "2026-27",
      period: "S1",
      originCourseEditionIds: [editionV1],
      destinationCourseEditionIds: [destEdition],
      ruleVersionIds: [ruleId],
      similarityModelVersion: "sim-v1",
      llmModelVersion: "llm-v1",
      promptVersion: "prompt-v1",
      isPartial: false,
    });
    const regB = await registerAnalysisMemory({
      analysisId: analysisB,
      originInstitutionId,
      destinationInstitutionId,
      academicYear: "2026-27",
      period: "S2",
      originCourseEditionIds: [editionV1],
      destinationCourseEditionIds: [destEdition],
      ruleVersionIds: [ruleId],
      similarityModelVersion: "sim-v1",
      llmModelVersion: null,
      promptVersion: null,
      isPartial: true,
    });
    const regUnrelated = await registerAnalysisMemory({
      analysisId: analysisUnrelated,
      originInstitutionId,
      destinationInstitutionId,
      academicYear: "2026-27",
      period: "S1",
      originCourseEditionIds: [unrelatedEdition],
      destinationCourseEditionIds: [destEdition],
      ruleVersionIds: [ruleId],
      similarityModelVersion: "sim-v1",
      llmModelVersion: "llm-v1",
      promptVersion: "prompt-v1",
      isPartial: false,
    });
    if (!regA.ok || !regB.ok || !regUnrelated.ok) {
      throw new Error("Expected fixture registrations to succeed");
    }

    // First invalidation marks both dependent analyses (complete and partial).
    const firstPass = await markAffectedAnalysesForReview({
      triggerKind: "course_edition_superseded",
      previousVersionId: editionV1,
      newVersionId: editionV2,
      actorUserId: actor,
    });
    expect(firstPass.markedCount).toBe(2);
    expect(firstPass.affectedAnalysisIds.sort()).toEqual(
      [analysisA, analysisB].sort(),
    );

    const updatedA = await getAnalysisMemory(analysisA);
    expect(updatedA?.reviewStatus).toBe("needs_review");
    expect(updatedA?.needsReviewReason).toBe("course_edition_superseded");
    expect(updatedA?.markedForReviewAt).toBeInstanceOf(Date);

    const updatedB = await getAnalysisMemory(analysisB);
    expect(updatedB?.reviewStatus).toBe("needs_review");

    // Unrelated analysis stays current and reusable.
    const untouched = await getAnalysisMemory(analysisUnrelated);
    expect(untouched?.reviewStatus).toBe("current");
    expect(
      (
        await findReusableAnalysis({
          fingerprint: regUnrelated.memory.inputFingerprint,
        })
      ).reusable,
    ).toBe(true);

    // Invalidated analyses are no longer reusable (in complete or partial mode).
    expect(
      await findReusableAnalysis({
        fingerprint: regA.memory.inputFingerprint,
        requireComplete: true,
      }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "needs_review",
    });
    expect(
      await findReusableAnalysis({
        fingerprint: regB.memory.inputFingerprint,
        requireComplete: false,
      }),
    ).toEqual({
      reusable: false,
      analysis: null,
      reason: "needs_review",
    });

    // Invalidation events are persisted append-only.
    const eventsA = await listInvalidationEvents(analysisA);
    expect(eventsA).toHaveLength(1);
    expect(eventsA[0]).toMatchObject({
      analysisMemoryId: regA.memory.id,
      triggerKind: "course_edition_superseded",
      previousVersionId: editionV1,
      newVersionId: editionV2,
    });

    // Idempotency: repeating the exact same invalidation does zero writes and zero extra audits.
    const secondPass = await markAffectedAnalysesForReview({
      triggerKind: "course_edition_superseded",
      previousVersionId: editionV1,
      newVersionId: editionV2,
      actorUserId: actor,
    });
    expect(secondPass).toEqual({
      markedCount: 0,
      affectedAnalysisIds: [],
      affectedMemoryIds: [],
    });
    expect(await listInvalidationEvents(analysisA)).toHaveLength(1);

    const { rows: auditRows } = await sql().query(
      `SELECT action, subject_type, subject_id, actor_user_id, metadata
       FROM audit.event
       WHERE subject_id = $1 AND action = 'memory.analyses_marked_for_review'`,
      [editionV1],
    );
    expect(auditRows).toEqual([
      {
        action: "memory.analyses_marked_for_review",
        subject_type: "course_edition",
        subject_id: editionV1,
        actor_user_id: actor,
        metadata: {
          triggerKind: "course_edition_superseded",
          newVersionId: editionV2,
          markedCount: 2,
        },
      },
    ]);
  });

  it("cascades needs_review transactionally via @ea/catalog and @ea/institutions publication hooks", async () => {
    const originInstitutionId = await saveInstitutionalEntry("institution", {
      code: `MEM-ORIG-${randomUUID().slice(0, 8)}`,
      name: "Universidad Memoria Origen",
      country: "España",
      website: "https://origin.example.test",
    });
    const destinationInstitutionId = await saveInstitutionalEntry(
      "institution",
      {
        code: `MEM-DEST-${randomUUID().slice(0, 8)}`,
        name: "Universidad Memoria Destino",
        country: "Alemania",
        website: "https://dest.example.test",
      },
    );

    // 1. Publish a rule v1 and a course edition v1.
    const ruleV1Result = await saveRule(
      null,
      {
        institutionId: originInstitutionId,
        type: "minimum_load",
        params: { mode: "fraction", numerator: "2", denominator: "3" },
        status: "published",
        validFrom: "2026-09-01",
        ...quote,
      },
      actor,
    );
    if (!ruleV1Result.ok) throw new Error(ruleV1Result.error);
    const ruleV1Id = ruleV1Result.id;

    const course = await resolveCourse(
      {
        institutionId: originInstitutionId,
        code: "MEM-101",
        title: "Asignatura Memoria Ficticia",
      },
      actor,
    );
    const source = await registerSource({
      institutionId: originInstitutionId,
      url: `https://origin.example.test/guides/${course.id}`,
      kind: "html",
      connector: catalogProfile.profileId,
    });
    const now = Date.now();
    const draftV1 = await createReviewedDraft(
      course,
      source,
      "6",
      new Date(now - 60_000),
    );
    const pubV1 = await publishCourseEdition(draftV1.id, actor);
    const editionV1Id = pubV1.edition.id;

    // 2. Register two analyses: one invalidated by rule change, another by edition supersession.
    const ruleBoundAnalysisId = randomUUID();
    const editionBoundAnalysisId = randomUUID();
    const otherDestEditionId = randomUUID();

    const regRuleBound = await registerAnalysisMemory({
      analysisId: ruleBoundAnalysisId,
      originInstitutionId,
      destinationInstitutionId,
      academicYear: "2026-27",
      period: "S1",
      originCourseEditionIds: [randomUUID()],
      destinationCourseEditionIds: [otherDestEditionId],
      ruleVersionIds: [ruleV1Id],
      similarityModelVersion: "sim-v1",
      llmModelVersion: "llm-v1",
      promptVersion: "prompt-v1",
      isPartial: false,
    });
    const regEditionBound = await registerAnalysisMemory({
      analysisId: editionBoundAnalysisId,
      originInstitutionId,
      destinationInstitutionId,
      academicYear: "2026-27",
      period: "S1",
      originCourseEditionIds: [editionV1Id],
      destinationCourseEditionIds: [otherDestEditionId],
      ruleVersionIds: [],
      similarityModelVersion: "sim-v1",
      llmModelVersion: "llm-v1",
      promptVersion: "prompt-v1",
      isPartial: false,
    });
    if (!regRuleBound.ok || !regEditionBound.ok) {
      throw new Error("Expected hook test registrations to succeed");
    }

    // 3. Publish rule v2 with transactional hook -> marks ruleBoundAnalysisId as needs_review.
    const ruleV2Result = await saveRule(
      ruleV1Id,
      {
        type: "minimum_load",
        params: { mode: "fraction", numerator: "3", denominator: "4" },
        status: "published",
        validFrom: "2026-10-01",
        ...quote,
      },
      actor,
      {
        onRuleVersionPublished: async (event, tx) => {
          await markRuleVersionPublished(event, tx);
        },
      },
    );
    if (!ruleV2Result.ok) throw new Error(ruleV2Result.error);

    const ruleBoundAfter = await getAnalysisMemory(ruleBoundAnalysisId);
    expect(ruleBoundAfter?.reviewStatus).toBe("needs_review");
    expect(ruleBoundAfter?.needsReviewReason).toBe("rule_version_published");
    expect(await listInvalidationEvents(ruleBoundAnalysisId)).toMatchObject([
      {
        triggerKind: "rule_version_published",
        previousVersionId: ruleV1Id,
        newVersionId: ruleV2Result.id,
      },
    ]);
    // Edition-bound analysis (which did not depend on ruleV1Id) is still current.
    expect(
      (await getAnalysisMemory(editionBoundAnalysisId))?.reviewStatus,
    ).toBe("current");

    // 4. Publish course edition v2 superseding v1 with transactional hook -> marks editionBoundAnalysisId.
    const draftV2 = await createReviewedDraft(
      course,
      source,
      "4.5",
      new Date(now - 1_000),
    );
    const pubV2 = await publishCourseEdition(draftV2.id, actor, undefined, {
      onEditionSuperseded: async (event, tx) => {
        await markCourseEditionSuperseded(event, tx);
      },
    });
    expect(pubV2.changed).toBe(true);
    expect(pubV2.edition.supersedesEditionId).toBe(editionV1Id);

    const editionBoundAfter = await getAnalysisMemory(editionBoundAnalysisId);
    expect(editionBoundAfter?.reviewStatus).toBe("needs_review");
    expect(editionBoundAfter?.needsReviewReason).toBe(
      "course_edition_superseded",
    );
    expect(await listInvalidationEvents(editionBoundAnalysisId)).toMatchObject([
      {
        triggerKind: "course_edition_superseded",
        previousVersionId: editionV1Id,
        newVersionId: pubV2.edition.id,
      },
    ]);
  });
});
