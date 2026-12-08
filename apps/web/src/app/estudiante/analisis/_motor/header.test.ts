import type { AnalysisDetailRecord, AnalysisRuleVerdict } from "@ea/engine";
import { describe, expect, it } from "vitest";
import {
  canVerifyOriginContext,
  type MotorHeaderInput,
  motorHeader,
  originEditionsFromSnapshots,
} from "./header";

const verdict = (ruleId: string | null): AnalysisRuleVerdict => ({
  ruleId,
  type: "block_credits",
  verdict: "cumple",
  sourceUrl: null,
  sourceQuote: null,
});

const block = (
  index: number,
  origin: string[],
  destination: string[],
  rules: (string | null)[] = [],
) => ({
  id: `b${index}`,
  analysisId: "a1",
  blockIndex: index,
  originCourseEditionIds: origin,
  destinationCourseEditionIds: destination,
  status: "recomendada" as const,
  originCreditsTotal: "6",
  destinationCreditsTotal: "6",
  creditsSystem: "ECTS",
  ruleVerdicts: rules.map(verdict),
  claims: [],
  doubts: [],
});

function analysis(
  over: Partial<AnalysisDetailRecord> = {},
): AnalysisDetailRecord {
  return {
    id: "a1",
    userId: "u1",
    originInstitutionId: "o",
    destinationInstitutionId: "bo",
    contextId: "c1",
    inputFingerprint: "f",
    status: "completed",
    isPartial: false,
    similarityModelVersion: "v1",
    llmModelVersion: null,
    promptVersion: null,
    ruleVerdicts: [],
    disclaimer: "Esto es una recomendación. Decide tu universidad.",
    createdAt: new Date("2026-12-08T10:00:00Z"),
    completedAt: new Date("2026-12-08T10:05:00Z"),
    blocks: [
      block(0, ["e-est", "e-ia"], ["e-sl"], ["r1", "r2"]),
      block(1, ["e-red"], ["e-reti"], ["r1", null]),
    ],
    doubts: [],
    ...over,
  };
}

function input(over: Partial<MotorHeaderInput> = {}): MotorHeaderInput {
  return {
    analysis: analysis(),
    destination: { id: "bo", name: "Bolonia", code: "UNIBO" },
    editions: [
      { editionId: "e-est", academicYear: "2026-27" },
      { editionId: "e-sl", academicYear: "2026-27" },
      { editionId: "e-reti", academicYear: "2025-26" },
      { editionId: "e-unused", academicYear: "2019-20" },
    ],
    originContext: {
      id: "c1",
      institutionId: "o",
      originCourseIds: ["course-est", "course-ia", "course-red"],
      updatedAt: new Date("2026-12-08T09:50:00Z"),
    },
    originEditions: [
      {
        editionId: "e-est",
        courseId: "course-est",
        institutionId: "o",
        creditsValue: "6",
        creditsSystem: "ECTS",
        publishedAt: new Date("2026-09-01T08:00:00Z"),
      },
      {
        editionId: "e-ia",
        courseId: "course-ia",
        institutionId: "o",
        creditsValue: "12",
        creditsSystem: "ECTS",
        publishedAt: new Date("2026-09-01T08:00:00Z"),
      },
      {
        editionId: "e-red",
        courseId: "course-red",
        institutionId: "o",
        creditsValue: "12",
        creditsSystem: "ECTS",
        publishedAt: new Date("2026-09-01T08:00:00Z"),
      },
    ],
    draftId: null,
    ...over,
  };
}

describe("motorHeader (M6-09)", () => {
  it("states the blocks for the student's credits and what it rests on", () => {
    const h = motorHeader(input());
    expect(h.route).toEqual({
      destination: "Bolonia",
      code: "UNIBO",
      href: "/estudiante?destino=bo",
    });
    expect(h.headline).toEqual({
      kind: "resultado",
      destination: "Bolonia",
      blocks: 2,
      total: { credits: "30", system: "ECTS" },
    });
    expect(h.status).toEqual({
      kind: "completado",
      at: "2026-12-08T10:05:00.000Z",
    });
    // Only the years of the guides the blocks cite.
    expect(h.guideYears).toEqual(["2025/26", "2026/27"]);
    expect(h.ai).toBe("activa");
    // Distinct sourced rules; a verdict without rule is not a rule.
    expect(h.rules).toBe(2);
    expect(h.reanalyze).toEqual({ destinationId: "bo" });
    expect(h.proposal).toEqual({
      kind: "crear",
      href: "/estudiante/propuestas?analysisId=a1",
    });
  });

  it("opens the existing draft instead of creating one", () => {
    expect(motorHeader(input({ draftId: "d1" })).proposal).toEqual({
      kind: "abrir",
      href: "/estudiante/propuestas/d1",
    });
  });

  it("gives no total when the origin credits cannot be added up", () => {
    const mixed = motorHeader(
      input({
        originContext: {
          id: "c1",
          institutionId: "o",
          originCourseIds: ["course-est", "course-ia", "course-red"],
          updatedAt: new Date("2026-12-08T09:50:00Z"),
        },
        originEditions: [
          {
            editionId: "e-est",
            courseId: "course-est",
            institutionId: "o",
            creditsValue: "6",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
          {
            editionId: "e-ia",
            courseId: "course-ia",
            institutionId: "o",
            creditsValue: "3",
            creditsSystem: "CFU",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
          {
            editionId: "e-red",
            courseId: "course-red",
            institutionId: "o",
            creditsValue: "6",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
        ],
      }),
    );
    expect(mixed.headline).toMatchObject({ total: null });
    const missing = motorHeader(
      input({
        originEditions: [
          {
            editionId: "e-est",
            courseId: "course-est",
            institutionId: "o",
            creditsValue: null,
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
          {
            editionId: "e-ia",
            courseId: "course-ia",
            institutionId: "o",
            creditsValue: "12",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
          {
            editionId: "e-red",
            courseId: "course-red",
            institutionId: "o",
            creditsValue: "12",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
        ],
      }),
    );
    expect(missing.headline).toMatchObject({ total: null });
  });

  it("says when a change asks for review, and does not create a draft then", () => {
    const h = motorHeader(
      input({
        analysis: analysis({
          status: "needs_review",
          reviewMarkedAt: new Date("2026-12-08T12:00:00Z"),
        }),
      }),
    );
    expect(h.status).toEqual({
      kind: "a_revisar",
      at: "2026-12-08T12:00:00.000Z",
    });
    expect(h.proposal).toBeNull();
    expect(h.reanalyze).toEqual({ destinationId: "bo" });
  });

  it("while it runs there is nothing to propose or re-request", () => {
    const h = motorHeader(
      input({
        analysis: analysis({
          status: "running",
          blocks: [],
          completedAt: null,
        }),
      }),
    );
    expect(h.headline).toEqual({ kind: "analizando", destination: "Bolonia" });
    expect(h.status).toEqual({ kind: "en_curso" });
    expect(h.ai).toBeNull();
    expect(h.reanalyze).toBeNull();
    expect(h.proposal).toBeNull();
  });

  it("reports a failure and lets the student try again", () => {
    const h = motorHeader(
      input({ analysis: analysis({ status: "failed", blocks: [] }) }),
    );
    expect(h.headline).toEqual({ kind: "fallido", destination: "Bolonia" });
    expect(h.status).toEqual({ kind: "fallido" });
    expect(h.reanalyze).toEqual({ destinationId: "bo" });
  });

  it("marks the AI layer as off in partial mode", () => {
    expect(
      motorHeader(input({ analysis: analysis({ isPartial: true }) })).ai,
    ).toBe("apagada");
  });

  it("omits the credit total when the student modified their context after the analysis (#178)", () => {
    // Analysis ran at 10:00 for 30 ECTS; at 11:00 the student changed their
    // selection to 18 ECTS. Reopening the historical analysis must not show
    // "para tus 18 ECTS".
    const h = motorHeader(
      input({
        originContext: {
          id: "c1",
          institutionId: "o",
          originCourseIds: ["course-est", "course-ia"],
          updatedAt: new Date("2026-12-08T11:00:00Z"),
        },
        originEditions: [
          {
            editionId: "e-est",
            courseId: "course-est",
            institutionId: "o",
            creditsValue: "6",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
          {
            editionId: "e-ia",
            courseId: "course-ia",
            institutionId: "o",
            creditsValue: "12",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
        ],
      }),
    );
    expect(h.headline).toEqual({
      kind: "resultado",
      destination: "Bolonia",
      blocks: 2,
      total: null,
    });

    // Even when the modified context still covers the same courses, a later
    // update timestamp disqualifies it as proof of the historical selection.
    const editedSameCourses = motorHeader(
      input({
        originContext: {
          id: "c1",
          institutionId: "o",
          originCourseIds: ["course-est", "course-ia", "course-red"],
          updatedAt: new Date("2026-12-08T10:00:01Z"),
        },
      }),
    );
    expect(editedSameCourses.headline).toMatchObject({ total: null });
  });

  it("omits the credit total when the context is missing, recreated or from another institution", () => {
    expect(motorHeader(input({ originContext: null })).headline).toMatchObject({
      total: null,
    });
    expect(
      motorHeader(
        input({
          originContext: {
            id: "c2",
            institutionId: "o",
            originCourseIds: ["course-est", "course-ia", "course-red"],
            updatedAt: new Date("2026-12-08T09:50:00Z"),
          },
        }),
      ).headline,
    ).toMatchObject({ total: null });
    expect(
      motorHeader(
        input({
          originContext: {
            id: "c1",
            institutionId: "other-inst",
            originCourseIds: ["course-est", "course-ia", "course-red"],
            updatedAt: new Date("2026-12-08T09:50:00Z"),
          },
        }),
      ).headline,
    ).toMatchObject({ total: null });
  });

  it("omits the credit total when any selected origin course lacks a published edition (#178)", () => {
    // 4 selected courses, only 3 have a published current edition: must not
    // present the 30 ECTS subtotal as the student's total.
    const h = motorHeader(
      input({
        originContext: {
          id: "c1",
          institutionId: "o",
          originCourseIds: [
            "course-est",
            "course-ia",
            "course-red",
            "course-no-guide",
          ],
          updatedAt: new Date("2026-12-08T09:50:00Z"),
        },
      }),
    );
    expect(h.headline).toEqual({
      kind: "resultado",
      destination: "Bolonia",
      blocks: 2,
      total: null,
    });
  });

  it("omits the credit total when an origin edition was published or superseded after the analysis", () => {
    // An origin edition published after analysis.createdAt cannot prove the
    // credits at analysis time (superseded guide or newly published guide).
    const superseded = motorHeader(
      input({
        originEditions: [
          {
            editionId: "e-est",
            courseId: "course-est",
            institutionId: "o",
            creditsValue: "9",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-12-08T11:00:00Z"),
          },
          {
            editionId: "e-ia",
            courseId: "course-ia",
            institutionId: "o",
            creditsValue: "12",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
          {
            editionId: "e-red",
            courseId: "course-red",
            institutionId: "o",
            creditsValue: "12",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
        ],
      }),
    );
    expect(superseded.headline).toMatchObject({ total: null });

    // An uncovered origin course whose edition was published only after the
    // analysis must also disqualify the total.
    const newlyPublishedUncovered = motorHeader(
      input({
        originContext: {
          id: "c1",
          institutionId: "o",
          originCourseIds: [
            "course-est",
            "course-ia",
            "course-red",
            "course-is",
          ],
          updatedAt: new Date("2026-12-08T09:50:00Z"),
        },
        originEditions: [
          ...input().originEditions,
          {
            editionId: "e-is",
            courseId: "course-is",
            institutionId: "o",
            creditsValue: "6",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-12-08T10:30:00Z"),
          },
        ],
      }),
    );
    expect(newlyPublishedUncovered.headline).toMatchObject({ total: null });

    // Missing publication timestamp is not reliable evidence.
    const withoutPublishedAt = motorHeader(
      input({
        originEditions: input().originEditions.map((e, idx) =>
          idx === 0 ? { ...e, publishedAt: null } : e,
        ),
      }),
    );
    expect(withoutPublishedAt.headline).toMatchObject({ total: null });
  });

  it("omits the credit total when a block cites an origin edition absent from the verified selection", () => {
    const h = motorHeader(
      input({
        originEditions: input().originEditions.map((e) =>
          e.editionId === "e-est" ? { ...e, editionId: "e-est-v2" } : e,
        ),
      }),
    );
    expect(h.headline).toMatchObject({ total: null });
  });

  it("includes uncovered origin courses in the total only when all selected courses have pre-analysis editions", () => {
    // 4 selected courses (36 ECTS); the blocks cover 3 of them (30 ECTS) and
    // course-is has no matching block in the destination.
    const h = motorHeader(
      input({
        originContext: {
          id: "c1",
          institutionId: "o",
          originCourseIds: [
            "course-est",
            "course-ia",
            "course-red",
            "course-is",
          ],
          updatedAt: new Date("2026-12-08T09:50:00Z"),
        },
        originEditions: [
          ...input().originEditions,
          {
            editionId: "e-is",
            courseId: "course-is",
            institutionId: "o",
            creditsValue: "6",
            creditsSystem: "ECTS",
            publishedAt: new Date("2026-09-01T08:00:00Z"),
          },
        ],
      }),
    );
    expect(h.headline).toEqual({
      kind: "resultado",
      destination: "Bolonia",
      blocks: 2,
      total: { credits: "36", system: "ECTS" },
    });
  });

  it("deduplicates repeated courseIds in context without double-counting credits", () => {
    const h = motorHeader(
      input({
        originContext: {
          id: "c1",
          institutionId: "o",
          originCourseIds: [
            "course-est",
            "course-est",
            "course-ia",
            "course-red",
          ],
          updatedAt: new Date("2026-12-08T09:50:00Z"),
        },
      }),
    );
    expect(h.headline).toMatchObject({
      total: { credits: "30", system: "ECTS" },
    });
  });

  it("guards context eligibility and drops unpublished or missing edition snapshots", () => {
    const baseAnalysis = analysis();
    const baseContext = input().originContext;
    expect(canVerifyOriginContext(baseAnalysis, baseContext)).toBe(true);
    expect(
      canVerifyOriginContext(
        analysis({ status: "queued", completedAt: null }),
        baseContext,
      ),
    ).toBe(false);
    expect(
      canVerifyOriginContext(
        baseAnalysis,
        baseContext ? { ...baseContext, originCourseIds: [] } : null,
      ),
    ).toBe(false);

    const snapshots = originEditionsFromSnapshots(
      ["e-est", "e-ia", "e-red"],
      [
        {
          editionId: "e-est",
          courseId: "course-est",
          institutionId: "o",
          creditsValue: "6",
          creditsSystem: "ECTS",
          status: "published",
          publishedAt: new Date("2026-09-01T08:00:00Z"),
        },
        {
          editionId: "e-ia",
          courseId: "course-ia",
          institutionId: "o",
          creditsValue: "12",
          creditsSystem: "ECTS",
          status: "draft",
          publishedAt: null,
        },
      ],
    );
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.editionId).toBe("e-est");
    expect(
      motorHeader(input({ originEditions: snapshots })).headline,
    ).toMatchObject({ total: null });
  });
});
