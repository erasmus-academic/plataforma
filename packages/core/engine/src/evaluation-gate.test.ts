import { createAiPort, FakeAiAdapter } from "@ea/ai-port";
import { describe, expect, it } from "vitest";
import {
  ANALYSIS_DISCLAIMER,
  type ComputedAnalysisOutcome,
} from "./analysis-types.ts";
import { createSyntheticEvaluationFixture } from "./evaluation-fixture.ts";
import {
  auditAnalysisOutcomeInvariants,
  formatEvaluationGateReport,
  runEvaluationGate,
} from "./evaluation-gate.ts";

function makeInMemoryAiPort(adapter: FakeAiAdapter, enabled = true) {
  const cache = new Map<string, unknown>();
  return createAiPort({
    adapter,
    config: {
      aiEnabled: enabled,
      monthlyBudgetMicroEur: 5_000_000,
      budgetWarningRatio: 0.8,
    },
    store: {
      async findCache(key) {
        const k = `${key.operation}|${key.provider}|${key.model}|${key.schemaVersion}|${key.inputHash}`;
        return cache.has(k) ? { responseJson: cache.get(k) } : null;
      },
      async saveCache(key, responseJson) {
        const k = `${key.operation}|${key.provider}|${key.model}|${key.schemaVersion}|${key.inputHash}`;
        cache.set(k, responseJson);
      },
      async insertRun() {
        return "run-test";
      },
      async getMonthlySpentMicroEur() {
        return 0;
      },
    },
  });
}

describe("I2-11 evaluation gate (both layers + ADR-020 metrics)", () => {
  it("passes with zero critical errors on the synthetic fixture and reports recall@K and LLM delta", async () => {
    const fixture = createSyntheticEvaluationFixture();
    const report = await runEvaluationGate({
      scenarios: fixture.scenarios,
      aiPort: fixture.createDeterministicAiPort({ enabled: true }),
      kValues: [5, 10, 15],
      primaryK: 15,
      minRecallAtK: 0.9,
      baseLayerThresholds: {
        equivalenteMin: 0.2,
        parcialMin: 0.05,
      },
      now: () => new Date("2026-12-02T19:00:00.000Z"),
    });

    expect(report.passed).toBe(true);
    expect(report.criticalErrors).toEqual([]);
    expect(report.thresholdFailures).toEqual([]);
    expect(report.scenarioCount).toBe(2);
    expect(report.controlScenarioCount).toBe(2);

    const recall15 = report.recallByK.find((r) => r.k === 15);
    expect(recall15?.relevantRecallMacro).toBe(1);
    expect(recall15?.falseRuleExclusions).toBe(0);

    // Base operational layer always abstains; LLM layer adds verified coverage and accuracy.
    expect(report.baseLayerOperational.coverage).toBe(0);
    expect(report.baseLayerOperational.abstentions).toBe(7);
    expect(report.llmLayer.coverage).toBe(1);
    expect(report.llmLayer.totalAccuracy).toBeGreaterThan(0.5);
    expect(report.llmDelta.pairsImproved).toBeGreaterThan(0);

    const markdown = formatEvaluationGateReport(report);
    expect(markdown).toContain("APROBADA");
    expect(markdown).toContain("recall@K");
    expect(markdown).toContain("Aporte del LLM");
  });

  it("stays at zero critical errors in partial mode when AI is disabled", async () => {
    const fixture = createSyntheticEvaluationFixture();
    const report = await runEvaluationGate({
      scenarios: fixture.scenarios,
      aiPort: fixture.createDeterministicAiPort({ enabled: false }),
      primaryK: 15,
    });

    expect(report.passed).toBe(true);
    expect(report.criticalErrors).toEqual([]);
    expect(report.llmLayer.coverage).toBe(0);
    expect(report.llmLayer.abstentions).toBe(7);
  });

  it("counts hallucinated quotes discarded by the verifier as safe abstentions rather than critical errors", async () => {
    const fixture = createSyntheticEvaluationFixture();
    const firstScenario = fixture.scenarios[0];
    if (!firstScenario) throw new Error("expected synthetic scenario");
    const origId = firstScenario.originEditions[0]?.editionId ?? "";
    const destId = firstScenario.destinationEditions[0]?.editionId ?? "";
    const fragId = firstScenario.fragments[0]?.id ?? "";

    const hallucinatingAdapter = new FakeAiAdapter({
      onGenerateStructured() {
        return {
          blocks: [
            {
              originCourseEditionIds: [origId],
              destinationCourseEditionIds: [destId],
              proposedStatus: "recomendada",
              claims: [
                {
                  fragmentId: fragId,
                  quotedText: "Paraphrased text that does not exist verbatim.",
                  rationale: "El temario coincide completamente.",
                },
              ],
              doubts: [],
            },
          ],
          doubts: [],
        };
      },
    });

    const report = await runEvaluationGate({
      scenarios: [firstScenario],
      aiPort: makeInMemoryAiPort(hallucinatingAdapter, true),
      primaryK: 15,
    });

    expect(report.passed).toBe(true);
    expect(report.criticalErrors).toEqual([]);
    expect(report.verifierRejections).toBe(1);
    expect(report.llmLayer.abstentions).toBeGreaterThanOrEqual(1);
  });

  it("blocks integration when minRecallAtK or maxP95LatencyMs thresholds fail", async () => {
    const fixture = createSyntheticEvaluationFixture();
    const report = await runEvaluationGate({
      scenarios: fixture.scenarios,
      aiPort: fixture.createDeterministicAiPort({ enabled: true }),
      kValues: [1],
      primaryK: 1,
      minRecallAtK: 0.99,
      maxP95LatencyMs: 0,
    });

    expect(report.passed).toBe(false);
    expect(report.thresholdFailures.some((f) => f.includes("recall@1"))).toBe(
      true,
    );
    expect(
      report.thresholdFailures.some((f) => f.includes("p95 latency")),
    ).toBe(true);
  });

  it("detects DATOS critical error if PII leaks into prompt fragments", async () => {
    const fixture = createSyntheticEvaluationFixture();
    const baseScenario = fixture.scenarios[0];
    if (!baseScenario) throw new Error("expected synthetic scenario");
    const leakyScenario = {
      ...baseScenario,
      id: "synthetic-pii-leak",
      fragments: baseScenario.fragments.map((frag, idx) =>
        idx === 0
          ? { ...frag, text: `${frag.text} Contacto: prof@universidad.example` }
          : frag,
      ),
    };

    const report = await runEvaluationGate({
      scenarios: [leakyScenario],
      aiPort: fixture.createDeterministicAiPort({ enabled: false }),
      primaryK: 15,
    });

    expect(report.passed).toBe(false);
    expect(report.criticalErrorsByCode.DATOS).toBeGreaterThan(0);
    expect(formatEvaluationGateReport(report)).toContain("BLOQUEADA");
  });
});

describe("auditAnalysisOutcomeInvariants (all 6 critical error codes)", () => {
  const fixture = createSyntheticEvaluationFixture();
  const scenario = fixture.scenarios[0];
  if (!scenario) throw new Error("expected synthetic scenario");

  const origDb = scenario.originEditions[0]?.editionId ?? "";
  const destDb = scenario.destinationEditions[0]?.editionId ?? "";
  const destWrongPeriod = scenario.destinationEditions[3]?.editionId ?? "";
  const fragDb = scenario.fragments[0]?.id ?? "";

  function baseOutcome(): ComputedAnalysisOutcome {
    return {
      isPartial: false,
      partialReason: null,
      similarityModelVersion: "lexical-v1",
      llmModelVersion: "fake-v1",
      promptVersion: "prompt-v1",
      ruleVerdicts: [],
      blocks: [
        {
          blockIndex: 0,
          originCourseEditionIds: [origDb],
          destinationCourseEditionIds: [destDb],
          status: "recomendada",
          originCreditsTotal: "6",
          destinationCreditsTotal: "6",
          creditsSystem: "ECTS",
          ruleVerdicts: [],
          claims: [
            {
              fragmentId: fragDb,
              quotedText:
                "Relational model, SQL queries, normalization, indexing and ACID transactions.",
              rationale: "Temario coincidente en bases de datos.",
              sourceUrl: "https://example.test/synthetic-guides/syn-dst-db",
            },
          ],
          doubts: [],
        },
      ],
      doubts: [],
      discardedClaims: [],
      disclaimer: ANALYSIS_DISCLAIMER,
    };
  }

  function firstBlock(outcome: ComputedAnalysisOutcome) {
    const block = outcome.blocks[0];
    if (!block) throw new Error("expected first block");
    return block;
  }

  function firstClaim(outcome: ComputedAnalysisOutcome) {
    const claim = firstBlock(outcome).claims[0];
    if (!claim) throw new Error("expected first claim");
    return claim;
  }

  it("flags PERIODO and IDIOMA when recommending an incompatible pair", () => {
    const periodOutcome = baseOutcome();
    periodOutcome.blocks[0] = {
      ...firstBlock(periodOutcome),
      destinationCourseEditionIds: [destWrongPeriod],
    };
    const periodErrors = auditAnalysisOutcomeInvariants(
      scenario,
      periodOutcome,
    );
    expect(periodErrors.some((e) => e.code === "PERIODO")).toBe(true);

    const langScenario = {
      ...scenario,
      pairs: scenario.pairs.map((p) =>
        p.destinationEditionId === destDb
          ? { ...p, languageEligibility: "incompatible" as const }
          : p,
      ),
    };
    const langErrors = auditAnalysisOutcomeInvariants(
      langScenario,
      baseOutcome(),
    );
    expect(langErrors.some((e) => e.code === "IDIOMA")).toBe(true);
  });

  it("flags CREDITOS on repeated editions across blocks or wrong credit sums", () => {
    const doubleCounted = baseOutcome();
    doubleCounted.blocks.push({
      ...firstBlock(doubleCounted),
      blockIndex: 1,
    });
    const dupErrors = auditAnalysisOutcomeInvariants(scenario, doubleCounted);
    expect(dupErrors.some((e) => e.code === "CREDITOS")).toBe(true);

    const badSum = baseOutcome();
    badSum.blocks[0] = {
      ...firstBlock(badSum),
      destinationCreditsTotal: "12",
    };
    const sumErrors = auditAnalysisOutcomeInvariants(scenario, badSum);
    expect(sumErrors.some((e) => e.code === "CREDITOS")).toBe(true);
  });

  it("flags EVIDENCIA when a recomendada block lacks verified literal citations", () => {
    const noClaims = baseOutcome();
    noClaims.blocks[0] = { ...firstBlock(noClaims), claims: [] };
    expect(
      auditAnalysisOutcomeInvariants(scenario, noClaims).some(
        (e) => e.code === "EVIDENCIA",
      ),
    ).toBe(true);

    const paraphrased = baseOutcome();
    paraphrased.blocks[0] = {
      ...firstBlock(paraphrased),
      claims: [
        {
          ...firstClaim(paraphrased),
          quotedText: "This quote is not verbatim.",
        },
      ],
    };
    expect(
      auditAnalysisOutcomeInvariants(scenario, paraphrased).some(
        (e) => e.code === "EVIDENCIA",
      ),
    ).toBe(true);
  });

  it("flags ESTADO on forbidden endorsement terms, missing disclaimer, or partial-mode violation", () => {
    const forbidden = baseOutcome();
    forbidden.blocks[0] = {
      ...firstBlock(forbidden),
      claims: [
        {
          ...firstClaim(forbidden),
          rationale: "La asignatura queda convalidada automáticamente.",
        },
      ],
    };
    expect(
      auditAnalysisOutcomeInvariants(scenario, forbidden).some(
        (e) => e.code === "ESTADO",
      ),
    ).toBe(true);

    const partialLeak = baseOutcome();
    partialLeak.isPartial = true;
    expect(
      auditAnalysisOutcomeInvariants(scenario, partialLeak).some(
        (e) => e.code === "ESTADO",
      ),
    ).toBe(true);
  });
});
