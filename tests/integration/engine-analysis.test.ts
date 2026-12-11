import { createHash, randomUUID } from "node:crypto";
import { createAiPort, FakeAiAdapter } from "@ea/ai-port";
import {
  associatePlanCourse,
  createCourseDraft,
  type FieldFragmentRefs,
  type Period,
  publishCourseEdition,
  resolveCourse,
} from "@ea/catalog";
import { closeDb } from "@ea/db";
import {
  ANALYSIS_DISCLAIMER,
  getDestinationAnalysis,
  listDestinationAnalyses,
  requestDestinationAnalysis,
  runDestinationAnalysis,
} from "@ea/engine";
import type { ActiveMembership, Actor } from "@ea/identity";
import { saveEntry, saveRule } from "@ea/institutions";
import { closeJobs, drain } from "@ea/jobs";
import * as memory from "@ea/memory";
import { saveStudentContext } from "@ea/mobility";
import {
  type ConnectorExtractionProfile,
  extractCapture,
  recordCaptureReview,
  registerSource,
} from "@ea/sources";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createHandlers } from "../../apps/worker/src/handlers.ts";
import { closeSql, sql } from "./helpers.ts";

const teamActorId = "synthetic-engine-team";
const sourceMeta = {
  sourceUrl: "https://engine-test.example.test/fuente-publica",
  sourceQuote: "Fuente académica ficticia para pruebas de análisis I2-06a.",
};
const FORBIDDEN_ACADEMIC_WORDS =
  /\b(?:aprobad[oa]s?|convalidad[oa]s?|reconocid[oa]s?)\b/i;

const extractionProfile: ConnectorExtractionProfile = {
  profileId: "synthetic-engine-guide",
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

function makeActor(
  userId: string,
  memberships: ActiveMembership[],
  mfaEnabled = false,
): Actor {
  return { kind: "user", userId, mfaEnabled, memberships };
}

function makeMembership(
  role: "student" | "team",
  overrides: Partial<ActiveMembership> = {},
): ActiveMembership {
  return {
    role,
    scopeType: "global",
    scopeId: null,
    validFrom: new Date("2025-01-01T00:00:00Z"),
    validUntil: null,
    revokedAt: null,
    ...overrides,
  };
}

async function requireSavedId(
  promise: Promise<{ ok: true; id: string } | { ok: false; error: string }>,
): Promise<string> {
  const res = await promise;
  if (!res.ok) throw new Error(`Save failed: ${res.error}`);
  return res.id;
}

async function seedPublishedCourse(params: {
  institutionId: string;
  code: string;
  title: string;
  academicYear: string;
  credits: string;
  periodLabel: string;
  periodNormalized: Period;
  languageLabel: string;
  contents: string;
  outcomes: string;
}) {
  const course = await resolveCourse(
    {
      institutionId: params.institutionId,
      code: params.code,
      title: params.title,
    },
    teamActorId,
  );
  const srcRecord = await registerSource({
    institutionId: params.institutionId,
    url: `https://engine-test.example.test/guides/${course.id}/${randomUUID()}`,
    kind: "html",
    connector: extractionProfile.profileId,
  });

  const html = [
    `<h1>${params.title}</h1>`,
    `<p>Code: ${params.code}</p>`,
    `<p>Credits: ${params.credits}</p>`,
    `<p>Period: ${params.periodLabel}</p>`,
    `<p>Language: ${params.languageLabel}</p>`,
    `<p id="contents">${params.contents}</p>`,
    `<p id="outcomes">${params.outcomes}</p>`,
  ].join("\n");
  const bytes = Buffer.from(html);
  const captureId = randomUUID();
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  await sql().query(
    `INSERT INTO sources.capture (id, source_id, source_url, status, content_type, file_key, captured_at)
     VALUES ($1, $2, $3, 'downloaded', 'text/html', $4, now())`,
    [captureId, srcRecord.id, srcRecord.url, `captures/${sha256}`],
  );

  const extracted = await extractCapture({
    captureId,
    profile: extractionProfile,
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
    decidedBy: teamActorId,
    notes: "Published synthetic fixture for I2-06a",
  });

  const refs: FieldFragmentRefs = {};
  for (const frag of extracted.fragments) {
    if (frag.field === "section") continue;
    const field = frag.field as keyof FieldFragmentRefs;
    const existing = refs[field];
    if (existing) existing.push(frag.id);
    else refs[field] = [frag.id];
  }

  const draft = await createCourseDraft(
    {
      courseId: course.id,
      extractionId: extracted.extraction.id,
      academicYear: params.academicYear,
      periodNormalized: params.periodNormalized,
      fieldFragmentRefs: refs,
    },
    teamActorId,
  );

  const published = await publishCourseEdition(draft.id, teamActorId);
  const contentsFragment = extracted.fragments.find(
    (f) => f.field === "contents",
  );
  if (!contentsFragment) {
    throw new Error(`Expected contents fragment for ${params.code}`);
  }

  return {
    courseId: course.id,
    editionId: published.edition.id,
    extractionId: extracted.extraction.id,
    contentsFragment,
  };
}

afterAll(async () => {
  await closeJobs();
  await closeDb();
  await closeSql();
});

describe("engine analysis core end-to-end (I2-06a)", () => {
  it("runs partial mode when AI is off, never reuses partial as complete, verifies literal citations, prevents double counting, reuses complete via @ea/memory, and enforces UserResource authorization", async () => {
    const suffix = randomUUID().slice(0, 8);
    const academicYear = "2026-27";
    const asOf = "2026-10-15";

    // 1. Seed origin and destination institutions, degree, study plan, courses and rules.
    const originInstId = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `ORIG-${suffix}`,
          name: `Origin University ${suffix}`,
          country: "ES",
          website: "https://origin.example.test",
          ...sourceMeta,
        },
        teamActorId,
      ),
    );
    const destInstId = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `DEST-${suffix}`,
          name: `Destination University ${suffix}`,
          country: "DE",
          website: "https://dest.example.test",
          ...sourceMeta,
        },
        teamActorId,
      ),
    );
    const otherInstId = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `OTHR-${suffix}`,
          name: `Other University ${suffix}`,
          country: "FR",
          website: "https://other.example.test",
          ...sourceMeta,
        },
        teamActorId,
      ),
    );
    const degreeId = await requireSavedId(
      saveEntry(
        "degree",
        null,
        {
          institutionId: originInstId,
          name: `Data Engineering ${suffix}`,
          level: "Grado",
          ...sourceMeta,
        },
        teamActorId,
      ),
    );
    const studyPlanId = await requireSavedId(
      saveEntry(
        "studyPlan",
        null,
        {
          degreeId,
          code: `PLAN-${suffix}`,
          validFrom: "2026-01-01",
          ...sourceMeta,
        },
        teamActorId,
      ),
    );

    const origAlgo = await seedPublishedCourse({
      institutionId: originInstId,
      code: `ALG-${suffix}`,
      title: "Algoritmos y Estructuras de Datos",
      academicYear,
      credits: "6 ECTS",
      periodLabel: "S1",
      periodNormalized: "S1",
      languageLabel: "Español",
      contents: "Grafos, programación dinámica y análisis de complejidad.",
      outcomes: "Diseñar algoritmos eficientes.",
    });
    const origStats = await seedPublishedCourse({
      institutionId: originInstId,
      code: `EST-${suffix}`,
      title: "Estadística Aplicada",
      academicYear,
      credits: "4.35 ECTS",
      periodLabel: "S1",
      periodNormalized: "S1",
      languageLabel: "Español",
      contents:
        "Inferencia estadística, regresión lineal y contraste de hipótesis.",
      outcomes: "Aplicar modelos estadísticos.",
    });
    const otherPlanId = await requireSavedId(
      saveEntry(
        "studyPlan",
        null,
        {
          degreeId,
          code: `OTHER-PLAN-${suffix}`,
          validFrom: "2026-01-01",
          ...sourceMeta,
        },
        teamActorId,
      ),
    );
    const outsidePlan = await seedPublishedCourse({
      institutionId: originInstId,
      code: `OUTSIDE-${suffix}`,
      title: "Materia de otro plan del mismo grado",
      academicYear,
      credits: "6 ECTS",
      periodLabel: "S1",
      periodNormalized: "S1",
      languageLabel: "Español",
      contents: "Grafos, programación dinámica y análisis de complejidad.",
      outcomes: "Diseñar algoritmos eficientes.",
    });
    const foreign = await seedPublishedCourse({
      institutionId: otherInstId,
      code: `ALG-${suffix}`,
      title: "Materia de otra institución con el mismo código",
      academicYear,
      credits: "6 ECTS",
      periodLabel: "S1",
      periodNormalized: "S1",
      languageLabel: "Español",
      contents: "Grafos, programación dinámica y análisis de complejidad.",
      outcomes: "Diseñar algoritmos eficientes.",
    });
    for (const courseId of [origAlgo.courseId, origStats.courseId]) {
      await associatePlanCourse({ studyPlanId, courseId }, teamActorId);
    }
    await associatePlanCourse(
      { studyPlanId: otherPlanId, courseId: outsidePlan.courseId },
      teamActorId,
    );
    await expect(
      associatePlanCourse(
        { studyPlanId, courseId: foreign.courseId },
        teamActorId,
      ),
    ).rejects.toMatchObject({ reason: "plan_issuer_mismatch" });
    // Even inconsistent historical membership must not cross issuer boundaries.
    await sql().query(
      "insert into catalog.plan_course (study_plan_id, course_id) values ($1, $2)",
      [studyPlanId, foreign.courseId],
    );

    // Destination offers two 3 ECTS courses forming an N:M (1:2) block = 6 ECTS,
    // one 4.35 ECTS course, and one S2 course excluded by period rule.
    const destAlgoPartA = await seedPublishedCourse({
      institutionId: destInstId,
      code: `DALG1-${suffix}`,
      title: "Graph Algorithms",
      academicYear,
      credits: "3 ECTS",
      periodLabel: "S1",
      periodNormalized: "S1",
      languageLabel: "Inglés",
      contents:
        "Shortest paths, graph traversal, greedy algorithms and complexity analysis.",
      outcomes: "Analyze asymptotic complexity of graph algorithms.",
    });
    const destAlgoPartB = await seedPublishedCourse({
      institutionId: destInstId,
      code: `DALG2-${suffix}`,
      title: "Dynamic Programming Lab",
      academicYear,
      credits: "3 ECTS",
      periodLabel: "S1",
      periodNormalized: "S1",
      languageLabel: "Inglés",
      contents:
        "Memoization, dynamic programming optimization and NP-completeness.",
      outcomes: "Implement dynamic programming solutions.",
    });
    const destStats = await seedPublishedCourse({
      institutionId: destInstId,
      code: `DEST-${suffix}`,
      title: "Statistical Inference",
      academicYear,
      credits: "4.35 ECTS",
      periodLabel: "S1",
      periodNormalized: "S1",
      languageLabel: "Inglés",
      contents:
        "Hypothesis testing, linear regression and Bayesian estimation.",
      outcomes: "Perform statistical inference on datasets.",
    });
    await seedPublishedCourse({
      institutionId: destInstId,
      code: `DS2-${suffix}`,
      title: "Spring Only Seminar",
      academicYear,
      credits: "6 ECTS",
      periodLabel: "S2",
      periodNormalized: "S2",
      languageLabel: "Inglés",
      contents: "Graph traversal and dynamic programming in spring.",
      outcomes: "Excluded because period is S2.",
    });

    // Institutional rules (I2-04) with mandatory public sources.
    await requireSavedId(
      saveRule(
        null,
        {
          institutionId: originInstId,
          centreId: null,
          degreeId,
          studyPlanId: null,
          type: "block_credits",
          status: "published",
          params: { system: "ECTS", tolerance: "0" },
          validFrom: "2026-01-01",
          validUntil: null,
          ...sourceMeta,
        },
        teamActorId,
      ),
    );
    await requireSavedId(
      saveRule(
        null,
        {
          institutionId: originInstId,
          centreId: null,
          degreeId,
          studyPlanId: null,
          type: "minimum_load",
          status: "published",
          params: { mode: "credits", system: "ECTS", minimum: "6" },
          validFrom: "2026-01-01",
          validUntil: null,
          ...sourceMeta,
        },
        teamActorId,
      ),
    );
    await requireSavedId(
      saveRule(
        null,
        {
          institutionId: originInstId,
          centreId: null,
          degreeId,
          studyPlanId: null,
          type: "period",
          status: "published",
          params: { compatible: { S1: ["S1"], anual: ["S1", "S2", "anual"] } },
          validFrom: "2026-01-01",
          validUntil: null,
          ...sourceMeta,
        },
        teamActorId,
      ),
    );
    await requireSavedId(
      saveRule(
        null,
        {
          institutionId: originInstId,
          centreId: null,
          degreeId,
          studyPlanId: null,
          type: "language",
          status: "published",
          params: { evidence: "declared_or_accredited", match: "any" },
          validFrom: "2026-01-01",
          validUntil: null,
          ...sourceMeta,
        },
        teamActorId,
      ),
    );

    const studentA = makeActor(`student-a-${suffix}`, [
      makeMembership("student"),
    ]);
    const studentB = makeActor(`student-b-${suffix}`, [
      makeMembership("student"),
    ]);

    const ctxA = await saveStudentContext(studentA, {
      institutionId: originInstId,
      degreeId,
      studyPlanId,
      academicYear,
      period: "S1",
      languages: ["Inglés"],
      originCourseIds: [origAlgo.courseId, origStats.courseId],
    });
    expect(ctxA.ok).toBe(true);
    if (!ctxA.ok) throw new Error("Failed to save student A context");
    // A previously stored selection may contain IDs outside the active plan.
    await sql().query(
      "update mobility.student_context set origin_course_ids = $1 where id = $2",
      [
        [
          origAlgo.courseId,
          origStats.courseId,
          outsidePlan.courseId,
          foreign.courseId,
        ],
        ctxA.context.id,
      ],
    );

    const ctxB = await saveStudentContext(studentB, {
      institutionId: originInstId,
      degreeId,
      studyPlanId,
      academicYear,
      period: "S1",
      languages: ["Inglés"],
      originCourseIds: [origAlgo.courseId, origStats.courseId],
    });
    expect(ctxB.ok).toBe(true);

    // 2. Partial mode with AI disabled via worker job `engine.analyze_destination`.
    const disabledAdapter = new FakeAiAdapter();
    const disabledPort = createAiPort({
      adapter: disabledAdapter,
      config: {
        aiEnabled: false,
        monthlyBudgetMicroEur: 0,
        budgetWarningRatio: 0.8,
      },
    });

    const partialRequest = await requestDestinationAnalysis(
      studentA,
      {
        destinationInstitutionId: destInstId,
        academicYear,
        asOf,
      },
      { enqueueJob: true },
    );
    expect(partialRequest.ok).toBe(true);
    if (!partialRequest.ok) throw new Error("Partial request failed");
    expect(partialRequest.reused).toBe(false);
    expect(partialRequest.enqueued).toBe(true);
    expect(partialRequest.analysis.status).toBe("queued");

    const partialHandlers = createHandlers({
      engineAnalysis: {
        aiPort: disabledPort,
        asOf,
        academicYear,
      },
    }).filter((h) => h.job.name === "engine.analyze_destination");
    const drainedPartial = await drain(partialHandlers, { maxJobs: 10 });
    expect(drainedPartial.completed).toBeGreaterThanOrEqual(1);
    expect(drainedPartial.failed).toBe(0);
    expect(disabledAdapter.callCount).toBe(0);

    const loadedPartial = await getDestinationAnalysis(
      studentA,
      partialRequest.analysis.id,
    );
    expect(loadedPartial.ok).toBe(true);
    if (!loadedPartial.ok) throw new Error("Load partial failed");
    expect(loadedPartial.analysis.status).toBe("completed");
    expect(loadedPartial.analysis.isPartial).toBe(true);
    expect(loadedPartial.analysis.llmModelVersion).toBeNull();
    expect(loadedPartial.analysis.promptVersion).toBeNull();
    expect(loadedPartial.analysis.disclaimer).toBe(ANALYSIS_DISCLAIMER);
    expect(loadedPartial.analysis.inputEditionIds).toEqual(
      expect.arrayContaining([origAlgo.editionId, origStats.editionId]),
    );
    expect(loadedPartial.analysis.inputEditionIds).not.toContain(
      outsidePlan.editionId,
    );
    expect(loadedPartial.analysis.inputEditionIds).not.toContain(
      foreign.editionId,
    );
    expect(loadedPartial.analysis.blocks.length).toBeGreaterThan(0);
    for (const block of loadedPartial.analysis.blocks) {
      expect(block.status).toBe("sin_evaluar");
      expect(block.claims).toEqual([]);
      expect(block.ruleVerdicts.length).toBeGreaterThan(0);
    }
    expect(
      loadedPartial.analysis.doubts.some((d) =>
        d.message.toLowerCase().includes("parecido de temario, sin evaluar"),
      ),
    ).toBe(true);

    // Partial memory record exists with its own partial fingerprint and dependencies.
    const partialMemory = await memory.getAnalysisMemory(
      partialRequest.analysis.id,
    );
    expect(partialMemory?.isPartial).toBe(true);
    const partialDeps = await memory.listAnalysisDependencies(
      partialRequest.analysis.id,
    );
    expect(partialDeps.some((d) => d.dependencyKind === "course_edition")).toBe(
      true,
    );
    expect(partialDeps.some((d) => d.dependencyKind === "rule")).toBe(true);

    // Worker idempotency: running the already completed analysis again does nothing.
    const idempotentRerun = await runDestinationAnalysis(
      partialRequest.analysis.id,
      { aiPort: disabledPort, asOf, academicYear },
    );
    expect(idempotentRerun.alreadyCompleted).toBe(true);
    expect(idempotentRerun.analysis.blocks).toHaveLength(
      loadedPartial.analysis.blocks.length,
    );

    // 3. Turn AI on: the prior partial analysis MUST NEVER be reused as complete (AR-12).
    const activeAdapter = new FakeAiAdapter({
      structuredCostMicroEur: 500,
      onGenerateStructured: () => ({
        blocks: [
          {
            // N:M block (1:2): 6 ECTS origin <-> 3 + 3 = 6 ECTS destination.
            originCourseEditionIds: [origAlgo.editionId],
            destinationCourseEditionIds: [
              destAlgoPartA.editionId,
              destAlgoPartB.editionId,
            ],
            proposedStatus: "recomendada",
            claims: [
              {
                fragmentId: destAlgoPartA.contentsFragment.id,
                quotedText: "graph traversal, greedy algorithms",
                rationale:
                  "El temario cubre recorrido de grafos y algoritmos voraces.",
              },
              {
                // Hallucinated quote -> must be discarded!
                fragmentId: destAlgoPartA.contentsFragment.id,
                quotedText: "quantum blockchain hypervisors",
                rationale: "Texto alucinado.",
              },
            ],
          },
          {
            // Only a fabricated quote -> must abstain as sin_evaluar!
            originCourseEditionIds: [origStats.editionId],
            destinationCourseEditionIds: [destStats.editionId],
            proposedStatus: "recomendada",
            claims: [
              {
                fragmentId: destStats.contentsFragment.id,
                quotedText: "non-existent citation text",
                rationale: "Cita inventada.",
              },
            ],
          },
          {
            // Attempts to double-count destAlgoPartA -> must be dropped!
            originCourseEditionIds: [origStats.editionId],
            destinationCourseEditionIds: [destAlgoPartA.editionId],
            proposedStatus: "recomendada",
            claims: [
              {
                fragmentId: destAlgoPartA.contentsFragment.id,
                quotedText: "graph traversal",
                rationale: "Doble conteo ilegal.",
              },
            ],
          },
        ],
        doubts: [],
      }),
    });
    const activePort = createAiPort({
      adapter: activeAdapter,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 5_000_000,
        budgetWarningRatio: 0.8,
      },
    });

    const completeRequest = await requestDestinationAnalysis(
      studentA,
      {
        destinationInstitutionId: destInstId,
        academicYear,
        asOf,
      },
      { enqueueJob: true },
    );
    expect(completeRequest.ok).toBe(true);
    if (!completeRequest.ok) throw new Error("Complete request failed");
    // Partial analysis was NOT reused as complete!
    expect(completeRequest.reused).toBe(false);
    expect(completeRequest.analysis.id).not.toBe(partialRequest.analysis.id);

    const activeHandlers = createHandlers({
      engineAnalysis: {
        aiPort: activePort,
        asOf,
        academicYear,
      },
    }).filter((h) => h.job.name === "engine.analyze_destination");
    const drainedActive = await drain(activeHandlers, { maxJobs: 10 });
    expect(drainedActive.completed).toBeGreaterThanOrEqual(1);
    expect(drainedActive.failed).toBe(0);
    expect(activeAdapter.callCount).toBe(1);

    const loadedComplete = await getDestinationAnalysis(
      studentA,
      completeRequest.analysis.id,
    );
    expect(loadedComplete.ok).toBe(true);
    if (!loadedComplete.ok) throw new Error("Load complete failed");
    const complete = loadedComplete.analysis;
    expect(complete.status).toBe("completed");
    expect(complete.isPartial).toBe(false);
    expect(complete.disclaimer).toBe(ANALYSIS_DISCLAIMER);
    expect(complete.blocks).toHaveLength(2);

    // Block 0: 1:2 N:M block, 6 ECTS exact, 1 literal verified claim (hallucination discarded), recomendada.
    const block0 = complete.blocks[0];
    expect(block0?.originCourseEditionIds).toEqual([origAlgo.editionId]);
    expect(block0?.destinationCourseEditionIds).toEqual([
      destAlgoPartA.editionId,
      destAlgoPartB.editionId,
    ]);
    expect(block0?.originCreditsTotal).toBe("6");
    expect(block0?.destinationCreditsTotal).toBe("6");
    expect(block0?.status).toBe("recomendada");
    expect(block0?.claims).toHaveLength(1);
    expect(block0?.claims[0]?.quotedText).toBe(
      "graph traversal, greedy algorithms",
    );

    // Block 1: hallucinated citation discarded -> abstained as sin_evaluar, exact 4.35 ECTS.
    const block1 = complete.blocks[1];
    expect(block1?.originCreditsTotal).toBe("4.35");
    expect(block1?.destinationCreditsTotal).toBe("4.35");
    expect(block1?.status).toBe("sin_evaluar");
    expect(block1?.claims).toEqual([]);

    // Duplicate-edition attempt was caught and flagged.
    expect(
      complete.doubts.some((d) => d.code === "duplicate_edition_prevented"),
    ).toBe(true);

    // Zero forbidden academic endorsement words anywhere in persisted output.
    const serializedComplete = JSON.stringify(complete);
    expect(FORBIDDEN_ACADEMIC_WORDS.test(serializedComplete)).toBe(false);

    // 4. Memory reuse: same student and another student both reuse complete analysis with 0 new AI calls.
    const reuseSameStudent = await requestDestinationAnalysis(
      studentA,
      { destinationInstitutionId: destInstId, academicYear, asOf },
      { enqueueJob: true },
    );
    expect(reuseSameStudent.ok).toBe(true);
    if (reuseSameStudent.ok) {
      expect(reuseSameStudent.reused).toBe(true);
      expect(reuseSameStudent.enqueued).toBe(false);
      expect(reuseSameStudent.analysis.id).toBe(complete.id);
    }

    const reuseOtherStudent = await requestDestinationAnalysis(
      studentB,
      { destinationInstitutionId: destInstId, academicYear, asOf },
      { enqueueJob: true },
    );
    expect(reuseOtherStudent.ok).toBe(true);
    if (!reuseOtherStudent.ok) throw new Error("Student B reuse failed");
    expect(reuseOtherStudent.reused).toBe(true);
    expect(reuseOtherStudent.enqueued).toBe(false);
    expect(reuseOtherStudent.analysis.id).not.toBe(complete.id);
    expect(reuseOtherStudent.analysis.userId).toBe(studentB.userId);
    expect(reuseOtherStudent.analysis.blocks).toHaveLength(2);
    // AI adapter was still only called ONCE total!
    expect(activeAdapter.callCount).toBe(1);

    // 5. Negative authorization checks per actor (UserResource).
    using eventReads = vi.spyOn(memory, "listInvalidationEvents");
    expect(
      await getDestinationAnalysis({ kind: "visitor" }, complete.id),
    ).toEqual({ ok: false, error: "unauthenticated" });
    expect(await getDestinationAnalysis(studentB, complete.id)).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(
      await getDestinationAnalysis(
        makeActor(`team-no-mfa-${suffix}`, [makeMembership("team")], false),
        complete.id,
      ),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(
      await getDestinationAnalysis(
        makeActor(`team-mfa-${suffix}`, [makeMembership("team")], true),
        complete.id,
      ),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(
      await getDestinationAnalysis(
        makeActor(studentA.userId, [
          makeMembership("student", {
            scopeType: "institution",
            scopeId: otherInstId,
          }),
        ]),
        complete.id,
      ),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(
      await getDestinationAnalysis(
        makeActor(studentA.userId, [
          makeMembership("student", {
            revokedAt: new Date("2025-06-01T00:00:00Z"),
          }),
        ]),
        complete.id,
      ),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(await getDestinationAnalysis(studentA, randomUUID())).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(eventReads).not.toHaveBeenCalled();

    // Tampered contextId or foreign ownerUserId on request/list is denied.
    expect(
      await requestDestinationAnalysis(studentB, {
        destinationInstitutionId: destInstId,
        contextId: ctxA.context.id,
      }),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(
      await listDestinationAnalyses(studentB, { ownerUserId: studentA.userId }),
    ).toEqual({ ok: false, error: "forbidden" });

    // 6. Memory invalidation transitions analysis view to needs_review.
    await memory.markCourseEditionSuperseded({
      previousEditionId: destAlgoPartA.editionId,
      newEditionId: randomUUID(),
      actorUserId: teamActorId,
    });
    const afterInvalidation = await getDestinationAnalysis(
      studentA,
      complete.id,
    );
    expect(afterInvalidation.ok).toBe(true);
    expect(eventReads).toHaveBeenCalledExactlyOnceWith(
      complete.id,
      expect.anything(),
    );
    if (afterInvalidation.ok) {
      expect(afterInvalidation.analysis.status).toBe("needs_review");
    }

    // 7. Audit events contain only opaque identifiers (no emails or user free text).
    const { rows: auditRows } = await sql().query<{
      action: string;
      metadata: Record<string, unknown>;
    }>(
      `SELECT action, metadata FROM audit.event
       WHERE subject_id IN ($1, $2, $3)
       ORDER BY occurred_at`,
      [partialRequest.analysis.id, complete.id, reuseOtherStudent.analysis.id],
    );
    expect(auditRows.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(auditRows)).not.toContain("@");
  });
});
