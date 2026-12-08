import type {
  AnalysisBlockRecord,
  AnalysisDetailRecord,
  AnalysisRuleVerdict,
} from "@ea/engine";
import { describe, expect, it } from "vitest";
import { type MotorPipelineInput, motorPipeline } from "./pipeline";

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
      block(0, ["e-est", "e-ia"], ["e-sl"], {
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

function input(over: Partial<MotorPipelineInput> = {}): MotorPipelineInput {
  return {
    analysis: analysis(),
    editions: [
      { editionId: "e-est", courseId: "est" },
      { editionId: "e-ia", courseId: "ia" },
      { editionId: "e-red", courseId: "red" },
      { editionId: "e-sl", courseId: "sl" },
      { editionId: "e-reti", courseId: "reti" },
    ],
    originCourseIds: ["est", "ia", "red", "so", "is"],
    ...over,
  };
}

describe("motorPipeline (M6-09, block 2)", () => {
  it("counts only what the analysis used", () => {
    expect(motorPipeline(input())).toEqual({
      // 5 distinct editions, 3 sourced rules, 2 distinct fragments.
      sources: { guides: 5, rules: 3, fragments: 2 },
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

  it("does not count a chosen course twice", () => {
    expect(
      motorPipeline(input({ originCourseIds: ["est", "est", "so"] }))?.reading,
    ).toMatchObject({ withoutBlock: 1 });
  });
});
