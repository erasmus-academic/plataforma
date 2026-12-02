import type { RuleRecord } from "@ea/institutions";
import { describe, expect, it } from "vitest";
import {
  buildPartialModeProposals,
  computeLexicalSimilarity,
  selectBaseLayerCandidates,
} from "./analysis-base-layer.ts";
import type { AnalysisEditionInput } from "./analysis-types.ts";

const INST_ORIG = "10000000-0000-4000-8000-000000000001";
const INST_DEST = "20000000-0000-4000-8000-000000000002";
const DEGREE_ORIG = "30000000-0000-4000-8000-000000000003";

function edition(
  overrides: Partial<AnalysisEditionInput> & {
    editionId: string;
    code: string;
    title: string;
  },
): AnalysisEditionInput {
  return {
    courseId: `course-${overrides.code}`,
    institutionId: INST_DEST,
    academicYear: "2026-27",
    creditsValue: "3",
    creditsSystem: "ECTS",
    periodRaw: "S1",
    periodNormalized: "S1",
    languages: ["Inglés"],
    contents: null,
    learningOutcomes: null,
    extractionId: `ext-${overrides.code}`,
    fieldFragmentRefs: {},
    sourceUrl: "https://example.test/course",
    ...overrides,
  };
}

const periodRule: RuleRecord = {
  id: "rule-period",
  institutionId: INST_ORIG,
  centreId: null,
  degreeId: DEGREE_ORIG,
  studyPlanId: null,
  previousId: null,
  type: "period",
  status: "published",
  params: { compatible: { S1: ["S1"] } },
  validFrom: "2026-01-01",
  validUntil: null,
  sourceUrl: "https://example.test/period",
  sourceQuote: "Solo asignaturas de S1 en movilidad de S1.",
};

describe("analysis-base-layer (AR-12 deterministic filtering & partial proposals)", () => {
  it("excludes only rule-incompatible courses, keeps unknown data, and never filters by credits", () => {
    const origin = edition({
      editionId: "11111111-1111-4111-8111-111111111111",
      institutionId: INST_ORIG,
      code: "ORIG-DB",
      title: "Databases and SQL",
      creditsValue: "6",
      contents: "Relational algebra, SQL optimization and ACID transactions",
    });

    const destMatchingLowCredits = edition({
      editionId: "22222222-2222-4222-8222-222222222221",
      code: "DEST-DB-3",
      title: "Relational Databases",
      creditsValue: "3", // Different from 6 ECTS — MUST NOT be filtered out!
      periodNormalized: "S1",
      contents: "SQL optimization and ACID transactions",
    });
    const destUnknownPeriod = edition({
      editionId: "22222222-2222-4222-8222-222222222222",
      code: "DEST-UNK",
      title: "Systems Programming",
      periodNormalized: "desconocido",
      languages: [],
      contents: "Operating systems and threads",
    });
    const destWrongPeriod = edition({
      editionId: "22222222-2222-4222-8222-222222222223",
      code: "DEST-S2",
      title: "Databases S2",
      periodNormalized: "S2",
      contents: "SQL optimization and ACID transactions",
    });

    const result = selectBaseLayerCandidates({
      originEditions: [origin],
      destinationEditions: [
        destWrongPeriod,
        destUnknownPeriod,
        destMatchingLowCredits,
      ],
      rules: [periodRule],
      asOf: "2026-10-01",
      scope: {
        institutionId: INST_ORIG,
        centreId: null,
        degreeId: DEGREE_ORIG,
        studyPlanId: null,
      },
      mobilityPeriod: "S1",
      studentLanguages: ["Inglés"],
      topK: 5,
    });

    expect(result.excludedByRule.map((e) => e.code)).toEqual(["DEST-S2"]);
    expect(result.topCandidates.map((c) => c.edition.code)).toEqual([
      "DEST-DB-3",
      "DEST-UNK",
    ]);
    expect(result.topCandidates[0]?.similarityScore).toBeGreaterThan(
      result.topCandidates[1]?.similarityScore ?? -1,
    );
  });

  it("cuts deterministically at topK and builds disjoint sin_evaluar proposals in partial mode", () => {
    const origins = [
      edition({
        editionId: "11111111-1111-4111-8111-111111111111",
        institutionId: INST_ORIG,
        code: "O1",
        title: "Machine Learning",
        contents: "regression classification neural networks",
      }),
      edition({
        editionId: "11111111-1111-4111-8111-111111111112",
        institutionId: INST_ORIG,
        code: "O2",
        title: "Computer Networks",
        contents: "routing protocols tcp sockets",
      }),
    ];
    const dests = [
      edition({
        editionId: "22222222-2222-4222-8222-222222222221",
        code: "D1",
        title: "Applied Machine Learning",
        contents: "classification and neural networks",
      }),
      edition({
        editionId: "22222222-2222-4222-8222-222222222222",
        code: "D2",
        title: "Network Protocols",
        contents: "routing protocols and tcp sockets",
      }),
      edition({
        editionId: "22222222-2222-4222-8222-222222222223",
        code: "D3",
        title: "Art History",
        contents: "renaissance sculpture",
      }),
    ];

    const base = selectBaseLayerCandidates({
      originEditions: origins,
      destinationEditions: dests,
      rules: [],
      asOf: "2026-10-01",
      scope: {
        institutionId: INST_ORIG,
        centreId: null,
        degreeId: DEGREE_ORIG,
        studyPlanId: null,
      },
      mobilityPeriod: "S1",
      studentLanguages: ["Inglés"],
      topK: 2,
    });
    expect(base.topCandidates).toHaveLength(2);
    expect(base.allCandidates).toHaveLength(3);

    const partialProposals = buildPartialModeProposals(
      origins,
      base.topCandidates,
    );
    expect(partialProposals).toHaveLength(2);
    expect(partialProposals[0]?.originCourseEditionIds).toEqual([
      origins[0]?.editionId,
    ]);
    expect(partialProposals[0]?.destinationCourseEditionIds).toEqual([
      dests[0]?.editionId,
    ]);
    expect(partialProposals[1]?.originCourseEditionIds).toEqual([
      origins[1]?.editionId,
    ]);
    expect(partialProposals[1]?.destinationCourseEditionIds).toEqual([
      dests[1]?.editionId,
    ]);
    for (const p of partialProposals) {
      expect(p.proposedStatus).toBe("sin_evaluar");
      expect(p.claims).toEqual([]);
      expect(p.doubts?.[0]?.message.toLowerCase()).toContain(
        "parecido de temario, sin evaluar",
      );
    }
    expect(computeLexicalSimilarity("Álgebra lineal", "algebra lineal")).toBe(
      1,
    );
  });

  it("blends stored embedding vectors in hybrid mode and degrades cleanly to lexical_only when absent (I2-05a)", () => {
    const origin = edition({
      editionId: "11111111-1111-4111-8111-111111111199",
      institutionId: INST_ORIG,
      code: "ORIG-SYS",
      title: "Fundamentos de Computadores",
      contents: "Arquitectura digital y microprocesadores.",
    });
    const destSemantic = edition({
      editionId: "22222222-2222-4222-8222-222222222291",
      code: "DEST-SEM",
      title: "Hardware Organization",
      contents: "Instruction set design and pipelining.",
    });
    const destUnrelated = edition({
      editionId: "22222222-2222-4222-8222-222222222292",
      code: "DEST-OTH",
      title: "Digital Marketing Foundations",
      contents: "Brand analytics and campaign management.",
    });

    const lexicalOnly = selectBaseLayerCandidates({
      originEditions: [origin],
      destinationEditions: [destUnrelated, destSemantic],
      rules: [],
      asOf: "2026-10-01",
      scope: {
        institutionId: INST_ORIG,
        centreId: null,
        degreeId: DEGREE_ORIG,
        studyPlanId: null,
      },
      mobilityPeriod: "S1",
      studentLanguages: ["Inglés"],
      topK: 5,
    });
    expect(lexicalOnly.topCandidates[0]?.rankingMode).toBe("lexical_only");
    expect(lexicalOnly.topCandidates[0]?.vectorScore).toBeNull();

    const vectorsByEditionId = new Map<string, readonly number[]>([
      [origin.editionId, [1, 0, 0]],
      [destSemantic.editionId, [0.99, 0.14, 0]],
      [destUnrelated.editionId, [-1, 0, 0]],
    ]);
    const hybrid = selectBaseLayerCandidates({
      originEditions: [origin],
      destinationEditions: [destUnrelated, destSemantic],
      rules: [],
      asOf: "2026-10-01",
      scope: {
        institutionId: INST_ORIG,
        centreId: null,
        degreeId: DEGREE_ORIG,
        studyPlanId: null,
      },
      mobilityPeriod: "S1",
      studentLanguages: ["Inglés"],
      topK: 5,
      vectorsByEditionId,
    });
    expect(hybrid.topCandidates[0]?.edition.code).toBe("DEST-SEM");
    expect(hybrid.topCandidates[0]?.rankingMode).toBe("hybrid");
    expect(hybrid.topCandidates[0]?.vectorScore).toBeGreaterThan(0.95);
    expect(hybrid.topCandidates[1]?.edition.code).toBe("DEST-OTH");

    const partial = buildPartialModeProposals([origin], hybrid.topCandidates, {
      vectorsByEditionId,
    });
    expect(partial).toHaveLength(1);
    expect(partial[0]?.destinationCourseEditionIds).toEqual([
      destSemantic.editionId,
    ]);
  });
});
