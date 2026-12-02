import {
  type AiPort,
  createAiPort,
  FakeAiAdapter,
} from "@ea/ai-port";
import type { RuleRecord } from "@ea/institutions";
import { describe, expect, it } from "vitest";
import { computeDestinationAnalysis } from "./analysis-llm.ts";
import {
  ANALYSIS_DISCLAIMER,
  type AnalysisEditionInput,
  type AnalysisFragmentInput,
} from "./analysis-types.ts";

const INST_ORIG = "10000000-0000-4000-8000-000000000001";
const INST_DEST = "20000000-0000-4000-8000-000000000002";
const DEGREE_ORIG = "30000000-0000-4000-8000-000000000003";

const ORIG_ED_1 = "11111111-1111-4111-8111-111111111111";
const DEST_ED_1 = "22222222-2222-4222-8222-222222222221";
const EXT_ORIG_1 = "aaaa0000-0000-4000-8000-000000000001";
const EXT_DEST_1 = "bbbb0000-0000-4000-8000-000000000001";
const FRAG_DEST_1 = "f1111111-1111-4111-8111-111111111111";

function createTestStore() {
  const runs: Array<{ costMicroEur: number; createdAt: Date }> = [];
  const cache = new Map<string, unknown>();
  return {
    async findCache(key: {
      operation: string;
      provider: string;
      model: string;
      schemaVersion: string;
      inputHash: string;
    }) {
      const k = `${key.operation}|${key.provider}|${key.model}|${key.schemaVersion}|${key.inputHash}`;
      if (!cache.has(k)) return null;
      return { responseJson: cache.get(k) };
    },
    async saveCache(
      key: {
        operation: string;
        provider: string;
        model: string;
        schemaVersion: string;
        inputHash: string;
      },
      responseJson: unknown,
    ) {
      const k = `${key.operation}|${key.provider}|${key.model}|${key.schemaVersion}|${key.inputHash}`;
      cache.set(k, responseJson);
    },
    async insertRun(record: { costMicroEur: number; createdAt: Date }) {
      runs.push(record);
      return `run-${runs.length}`;
    },
    async getMonthlySpentMicroEur() {
      return runs.reduce((sum, r) => sum + r.costMicroEur, 0);
    },
  };
}

function makeOriginEdition(): AnalysisEditionInput {
  return {
    editionId: ORIG_ED_1,
    courseId: "c-orig-1",
    institutionId: INST_ORIG,
    code: "BD-101",
    title: "Bases de Datos",
    academicYear: "2026-27",
    creditsValue: "6",
    creditsSystem: "ECTS",
    periodRaw: "S1",
    periodNormalized: "S1",
    languages: ["Español"],
    contents: "Modelo relacional, SQL, normalización y transacciones ACID.",
    learningOutcomes: "Diseñar bases de datos relacionales.",
    extractionId: EXT_ORIG_1,
    fieldFragmentRefs: {},
    sourceUrl: "https://example.test/orig-bd",
  };
}

function makeDestinationEdition(): AnalysisEditionInput {
  return {
    editionId: DEST_ED_1,
    courseId: "c-dest-1",
    institutionId: INST_DEST,
    code: "DB-201",
    title: "Database Systems",
    academicYear: "2026-27",
    creditsValue: "6",
    creditsSystem: "ECTS",
    periodRaw: "Autumn",
    periodNormalized: "S1",
    languages: ["Inglés"],
    contents: "Relational model, SQL optimization, BCNF and ACID transactions.",
    learningOutcomes: "Build normalized relational databases.",
    extractionId: EXT_DEST_1,
    fieldFragmentRefs: {},
    sourceUrl: "https://example.test/dest-db",
  };
}

function makeFragments(): AnalysisFragmentInput[] {
  return [
    {
      id: FRAG_DEST_1,
      extractionId: EXT_DEST_1,
      field: "contents",
      text: "Relational model, SQL optimization, BCNF and ACID transactions.",
      sourceUrl: "https://example.test/dest-db",
    },
  ];
}

function makeRules(): RuleRecord[] {
  return [
    {
      id: "rule-credits",
      institutionId: INST_ORIG,
      centreId: null,
      degreeId: DEGREE_ORIG,
      studyPlanId: null,
      previousId: null,
      type: "block_credits",
      status: "published",
      params: { system: "ECTS", tolerance: "0" },
      validFrom: "2026-01-01",
      validUntil: null,
      sourceUrl: "https://example.test/rules-credits",
      sourceQuote: "Mismo número de créditos ECTS.",
    },
    {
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
      sourceUrl: "https://example.test/rules-period",
      sourceQuote: "Coincidencia de semestre S1.",
    },
    {
      id: "rule-lang",
      institutionId: INST_ORIG,
      centreId: null,
      degreeId: DEGREE_ORIG,
      studyPlanId: null,
      previousId: null,
      type: "language",
      status: "published",
      params: { evidence: "declared_or_accredited", match: "any" },
      validFrom: "2026-01-01",
      validUntil: null,
      sourceUrl: "https://example.test/rules-lang",
      sourceQuote: "Idioma cubierto por el estudiante.",
    },
    {
      id: "rule-min-load",
      institutionId: INST_ORIG,
      centreId: null,
      degreeId: DEGREE_ORIG,
      studyPlanId: null,
      previousId: null,
      type: "minimum_load",
      status: "published",
      params: { mode: "credits", system: "ECTS", minimum: "6" },
      validFrom: "2026-01-01",
      validUntil: null,
      sourceUrl: "https://example.test/rules-load",
      sourceQuote: "Mínimo 6 ECTS en la propuesta.",
    },
  ];
}

describe("analysis-llm (FakeAiAdapter & partial fallback on AI off / budget / error)", () => {
  it("completes with verified literal citations and recommended status using FakeAiAdapter", async () => {
    const adapter = new FakeAiAdapter({
      onGenerateStructured: () => ({
        blocks: [
          {
            originCourseEditionIds: [ORIG_ED_1],
            destinationCourseEditionIds: [DEST_ED_1],
            proposedStatus: "recomendada",
            claims: [
              {
                fragmentId: FRAG_DEST_1,
                quotedText: "SQL optimization, BCNF and ACID transactions",
                rationale:
                  "El temario coincide en optimización SQL y transacciones ACID.",
              },
            ],
          },
        ],
        doubts: [],
      }),
    });

    const aiPort: AiPort = createAiPort({
      adapter,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
      store: createTestStore(),
    });

    const outcome = await computeDestinationAnalysis({
      aiPort,
      originEditions: [makeOriginEdition()],
      destinationEditions: [makeDestinationEdition()],
      fragments: makeFragments(),
      rules: makeRules(),
      asOf: "2026-10-01",
      scope: {
        institutionId: INST_ORIG,
        centreId: null,
        degreeId: DEGREE_ORIG,
        studyPlanId: null,
      },
      mobilityPeriod: "S1",
      studentLanguages: ["Inglés"],
    });

    expect(outcome.isPartial).toBe(false);
    expect(outcome.partialReason).toBeNull();
    expect(outcome.disclaimer).toBe(ANALYSIS_DISCLAIMER);
    expect(outcome.llmModelVersion).toBe("fake-analysis-v1");
    expect(outcome.blocks).toHaveLength(1);
    expect(outcome.blocks[0]?.status).toBe("recomendada");
    expect(outcome.blocks[0]?.claims).toHaveLength(1);
    expect(outcome.discardedClaims).toEqual([]);
    expect(adapter.structuredCalls).toHaveLength(1);
  });

  it("degrades cleanly to partial mode (isPartial=true, all sin_evaluar) when AI is disabled", async () => {
    const adapter = new FakeAiAdapter();
    const aiPort = createAiPort({
      adapter,
      config: {
        aiEnabled: false,
        monthlyBudgetMicroEur: 0,
        budgetWarningRatio: 0.8,
      },
      store: createTestStore(),
    });

    const outcome = await computeDestinationAnalysis({
      aiPort,
      originEditions: [makeOriginEdition()],
      destinationEditions: [makeDestinationEdition()],
      fragments: makeFragments(),
      rules: makeRules(),
      asOf: "2026-10-01",
      scope: {
        institutionId: INST_ORIG,
        centreId: null,
        degreeId: DEGREE_ORIG,
        studyPlanId: null,
      },
      mobilityPeriod: "S1",
      studentLanguages: ["Inglés"],
    });

    expect(adapter.callCount).toBe(0);
    expect(outcome.isPartial).toBe(true);
    expect(outcome.partialReason).toBe("ai_disabled");
    expect(outcome.llmModelVersion).toBeNull();
    expect(outcome.promptVersion).toBeNull();
    expect(outcome.disclaimer).toBe(ANALYSIS_DISCLAIMER);
    expect(outcome.blocks).toHaveLength(1);
    expect(outcome.blocks[0]?.status).toBe("sin_evaluar");
    expect(outcome.blocks[0]?.claims).toEqual([]);
    // Block and proposal rule verdicts are still evaluated and cited.
    expect(
      outcome.blocks[0]?.ruleVerdicts.find((v) => v.type === "block_credits")
        ?.verdict,
    ).toBe("cumple");
    expect(outcome.ruleVerdicts[0]?.verdict).toBe("cumple");
    expect(
      outcome.doubts.some((d) =>
        d.message.toLowerCase().includes("parecido de temario, sin evaluar"),
      ),
    ).toBe(true);
  });

  it("degrades cleanly to partial mode when monthly AI budget is exceeded or provider fails", async () => {
    const budgetPort = createAiPort({
      adapter: new FakeAiAdapter(),
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 0,
        budgetWarningRatio: 0.8,
      },
      store: createTestStore(),
    });

    const budgetOutcome = await computeDestinationAnalysis({
      aiPort: budgetPort,
      originEditions: [makeOriginEdition()],
      destinationEditions: [makeDestinationEdition()],
      fragments: makeFragments(),
      rules: makeRules(),
      asOf: "2026-10-01",
      scope: {
        institutionId: INST_ORIG,
        centreId: null,
        degreeId: DEGREE_ORIG,
        studyPlanId: null,
      },
      mobilityPeriod: "S1",
      studentLanguages: ["Inglés"],
    });

    expect(budgetOutcome.isPartial).toBe(true);
    expect(budgetOutcome.partialReason).toBe("budget_exceeded");
    expect(budgetOutcome.blocks[0]?.status).toBe("sin_evaluar");

    const failingAdapter = new FakeAiAdapter({
      onGenerateStructured: () => {
        throw new Error("Simulated upstream outage");
      },
    });
    const failingPort = createAiPort({
      adapter: failingAdapter,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
      store: createTestStore(),
    });

    const errorOutcome = await computeDestinationAnalysis({
      aiPort: failingPort,
      originEditions: [makeOriginEdition()],
      destinationEditions: [makeDestinationEdition()],
      fragments: makeFragments(),
      rules: makeRules(),
      asOf: "2026-10-01",
      scope: {
        institutionId: INST_ORIG,
        centreId: null,
        degreeId: DEGREE_ORIG,
        studyPlanId: null,
      },
      mobilityPeriod: "S1",
      studentLanguages: ["Inglés"],
    });

    expect(errorOutcome.isPartial).toBe(true);
    expect(errorOutcome.partialReason).toBe("provider_error");
    expect(errorOutcome.blocks[0]?.status).toBe("sin_evaluar");
    expect(errorOutcome.llmModelVersion).toBeNull();
  });
});
