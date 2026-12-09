import type {
  AnalysisBlockRecord,
  AnalysisDetailRecord,
  AnalysisRuleVerdict,
} from "@ea/engine";
import { describe, expect, it } from "vitest";
import type { OriginCoverageInput } from "./origin-coverage";
import { motorPipeline } from "./pipeline";

const verdict = (
  ruleId: string | null,
  value: AnalysisRuleVerdict["verdict"] = "cumple",
): AnalysisRuleVerdict => ({
  ruleId,
  type: "block_credits",
  verdict: value,
  sourceUrl: null,
  sourceQuote: null,
});

const claim = (id: string, fragmentId: string) => ({
  id,
  blockId: "b",
  fragmentId,
  quotedText: "cita",
  rationale: "razón",
});

const block = (
  index: number,
  origin: string[],
  destination: string[],
  over: Partial<AnalysisBlockRecord> = {},
): AnalysisBlockRecord => ({
  id: `b${index}`,
  analysisId: "a1",
  blockIndex: index,
  originCourseEditionIds: origin,
  destinationCourseEditionIds: destination,
  status: "recomendada",
  originCreditsTotal: "6",
  destinationCreditsTotal: "6",
  creditsSystem: "ECTS",
  ruleVerdicts: [],
  claims: [],
  doubts: [],
  ...over,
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
    ruleVerdicts: [verdict(null, "no_se_puede_comprobar")],
    disclaimer: "Esto es una recomendación. Decide tu universidad.",
    createdAt: new Date("2026-12-08T10:00:00Z"),
    completedAt: new Date("2026-12-08T10:05:00Z"),
    blocks: [
      block(0, ["e-est", "e-ia"], ["e-sl", "e-lab"], {
        ruleVerdicts: [verdict("r1"), verdict("r2")],
        claims: [claim("c1", "f1"), claim("c2", "f2")],
      }),
      block(1, ["e-red"], ["e-reti"], {
        ruleVerdicts: [verdict("r1"), verdict("r3", "no_cumple")],
        claims: [claim("c3", "f2")],
      }),
    ],
    doubts: [],
    changes: [],
    ...over,
  };
}

const context = {
  id: "c1",
  institutionId: "o",
  updatedAt: new Date("2026-12-08T09:00:00Z"),
  originCourseIds: ["est", "ia", "red", "so", "is"],
};

function input(over: Partial<OriginCoverageInput> = {}): OriginCoverageInput {
  return {
    analysis: analysis(),
    editions: ["est", "ia", "red", "sl", "lab", "reti"].map((courseId) => ({
      editionId: `e-${courseId}`,
      courseId,
      institutionId: context.originCourseIds.includes(courseId) ? "o" : "bo",
      status: "published",
      publishedAt: new Date("2026-09-01T10:00:00Z"),
      academicYear: "2026-27",
      creditsValue: "6",
      creditsSystem: "ECTS",
    })),
    originContext: context,
    ...over,
  };
}

describe("motorPipeline (M6-09, block 2)", () => {
  it("counts only what the analysis used", () => {
    expect(motorPipeline(input())).toEqual({
      // 6 distinct editions in two disjoint blocks, 3 sourced rules, 2 distinct fragments.
      sources: { guides: 6, rules: 3, fragments: 2 },
      // 1 proposal verdict + 4 block verdicts; 2 are not «cumple».
      rules: { checks: 5, warnings: 2 },
      // 3 verified citations; «so» and «is» have no block.
      reading: { kind: "activa", citations: 3, withoutBlock: 2 },
      changes: { guides: 0, rules: 0 },
    });
  });

  it("says the AI layer was off in partial mode", () => {
    expect(
      motorPipeline(input({ analysis: analysis({ isPartial: true }) }))
        ?.reading,
    ).toEqual({ kind: "apagada", withoutBlock: 2 });
  });

  it("counts the real changes by kind", () => {
    const at = new Date("2026-12-08T12:00:00Z");
    expect(
      motorPipeline(
        input({
          analysis: analysis({
            status: "needs_review",
            changes: [
              {
                kind: "course_edition_superseded",
                previousVersionId: "e1",
                newVersionId: "e2",
                at,
              },
              {
                kind: "rule_version_published",
                previousVersionId: "r1",
                newVersionId: "r9",
                at,
              },
              {
                kind: "course_edition_superseded",
                previousVersionId: "e3",
                newVersionId: "e4",
                at,
              },
            ],
          }),
        }),
      )?.changes,
    ).toEqual({ guides: 2, rules: 1 });
  });

  it("explains nothing before there is a result", () => {
    for (const status of ["queued", "running", "failed"] as const)
      expect(
        motorPipeline(input({ analysis: analysis({ status, blocks: [] }) })),
      ).toBeNull();
  });

  describe.each([false, true])(
    "historical selection, partial = %s",
    (isPartial) => {
      const result = analysis({ isPartial });
      const later = new Date("2026-12-09T10:00:00Z");
      const selection = (originContext: OriginCoverageInput["originContext"]) =>
        motorPipeline(input({ analysis: result, originContext }))?.reading;

      it("proves zero when the blocks cover the whole selection, even with repeated courses", () => {
        expect(
          selection({
            ...context,
            originCourseIds: ["est", "ia", "red", "ia"],
          }),
        ).toMatchObject({ withoutBlock: 0 });
      });

      it.each([
        ["deleted", null],
        ["recreated", { ...context, id: "another" }],
        ["different institution", { ...context, institutionId: "another" }],
        ["edited at request time", { ...context, updatedAt: result.createdAt }],
        [
          "expanded later",
          {
            ...context,
            originCourseIds: [...context.originCourseIds, "other"],
            updatedAt: later,
          },
        ],
        [
          "emptied later",
          { ...context, originCourseIds: [], updatedAt: later },
        ],
      ] satisfies [string, OriginCoverageInput["originContext"]][])(
        "retains the reading without a count when the selection was %s",
        (_, originContext) => {
          expect(selection(originContext)).toEqual(
            isPartial
              ? { kind: "apagada", withoutBlock: null }
              : { kind: "activa", citations: 3, withoutBlock: null },
          );
        },
      );

      it("keeps a missing historical block edition distinct from an uncovered course", () => {
        const { editions } = input();
        const snapshots = editions.map((e) =>
          e.courseId === "est" ? { ...e, editionId: "new-edition-of-est" } : e,
        );
        expect(
          motorPipeline(input({ analysis: result, editions: snapshots }))
            ?.reading,
        ).toMatchObject({ withoutBlock: null });
      });
    },
  );
});
