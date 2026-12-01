import { describe, expect, it } from "vitest";
import { evaluateRules, type RuleEvaluationInput } from "./evaluate-rules.ts";
import type { RuleParameters } from "./rule-parameters.ts";
import type { RuleRecord } from "./rules.ts";

const source = {
  sourceUrl: "https://example.test/rules",
  sourceQuote: "Synthetic evidence.",
};
const context = { asOf: "2030-10-01", scope: { institutionId: "test" } };
const noRule = {
  verdict: "no_se_puede_comprobar",
  reason: "no_applicable_sourced_rule",
  ruleId: null,
  sourceUrl: null,
  sourceQuote: null,
};
const credits = (amount: string, system = "test-credits") => ({
  amount,
  system,
});

function record(
  parameters: RuleParameters,
  change: Partial<RuleRecord> = {},
): RuleRecord {
  return {
    ...source,
    ...parameters,
    id: "rule-1",
    institutionId: "test",
    centreId: null,
    degreeId: null,
    studyPlanId: null,
    previousId: null,
    status: "published",
    validFrom: "2030-09-01",
    validUntil: null,
    ...change,
  };
}

function check(
  parameters: RuleParameters,
  data: Partial<RuleEvaluationInput>,
  verdict: string,
  reason?: string,
) {
  expect(
    evaluateRules([record(parameters)], { ...context, ...data }, [
      parameters.type,
    ]),
  ).toEqual([
    {
      ...source,
      ruleId: "rule-1",
      type: parameters.type,
      verdict,
      ...(reason ? { reason } : {}),
    },
  ]);
}

const exact = {
  type: "block_credits",
  params: { system: "test-credits", tolerance: "0" },
} as const;
const period = {
  type: "period",
  params: { compatible: { S1: ["S1"], anual: ["S1", "S2", "anual"] } },
} satisfies RuleParameters;

describe("evaluates block credit rules", () => {
  it("compares exact totals and symmetric tolerance boundaries", () => {
    check(
      exact,
      { block: { origin: credits("4.35"), destination: credits("4.350") } },
      "cumple",
    );
    check(
      exact,
      {
        block: {
          origin: credits("4.35"),
          destination: credits("4.350000000000000001"),
        },
      },
      "no_cumple",
    );
    const tolerant = {
      ...exact,
      params: { ...exact.params, tolerance: "1.1" },
    };
    check(
      tolerant,
      { block: { origin: credits("4.35"), destination: credits("3.25") } },
      "cumple",
    );
    check(
      tolerant,
      { block: { origin: credits("3.25"), destination: credits("4.35") } },
      "cumple",
    );
    check(
      tolerant,
      { block: { origin: credits("3.249"), destination: credits("4.35") } },
      "no_cumple",
    );
  });

  it("distinguishes an evidenced exception from the ordinary requirement", () => {
    const exception = {
      ...exact,
      params: {
        ...exact.params,
        exception: { condition: "test-condition", tolerance: "1" },
      },
    };
    const block = { origin: credits("4.35"), destination: credits("5.35") };
    check(
      exception,
      { block, conditions: { "test-condition": true } },
      "cumple",
      "exception_met",
    );
    check(
      exception,
      { block, conditions: { "test-condition": false } },
      "no_cumple",
    );
    check(exception, { block }, "no_se_puede_comprobar", "condition_unknown");
    check(
      exception,
      { block: { ...block, destination: credits("5.36") } },
      "no_cumple",
    );
    check(
      exception,
      { block: { ...block, destination: block.origin } },
      "cumple",
    );
  });

  it("requires amounts and matching systems or a sourced conversion", () => {
    const block = {
      origin: credits("1.1"),
      destination: credits("3.3", "other"),
    };
    check(
      exact,
      { block: { origin: block.origin } },
      "no_se_puede_comprobar",
      "missing_data",
    );
    check(exact, { block }, "no_se_puede_comprobar", "missing_conversion");
    const conversion = {
      ...source,
      fromSystem: "other",
      toSystem: "test-credits",
      numerator: "1",
      denominator: "3",
    };
    check(exact, { block, creditConversions: [conversion] }, "cumple");
    check(
      exact,
      { block, creditConversions: [{ ...conversion, sourceQuote: "" }] },
      "no_se_puede_comprobar",
      "missing_conversion",
    );
    check(
      exact,
      {
        block,
        creditConversions: [conversion, { ...conversion, numerator: "2" }],
      },
      "no_se_puede_comprobar",
      "missing_conversion",
    );
  });
});

describe("evaluates proposal load rules", () => {
  it("checks a decimal minimum and handles missing credits and systems", () => {
    const rule = {
      type: "minimum_load",
      params: { mode: "credits", system: "test-credits", minimum: "4.35" },
    } as const;
    check(rule, { proposal: { planned: credits("4.35") } }, "cumple");
    check(
      rule,
      { proposal: { planned: credits("4.349999999999999999") } },
      "no_cumple",
    );
    check(
      rule,
      { proposal: { planned: credits("4.35", "other") } },
      "no_se_puede_comprobar",
      "missing_conversion",
    );
    check(rule, {}, "no_se_puede_comprobar", "missing_data");
  });

  it("compares two thirds exactly at and just below the threshold", () => {
    const rule = {
      type: "minimum_load",
      params: { mode: "fraction", numerator: "2", denominator: "3" },
    } as const;
    const planned = credits("2.2");
    const referenceLoad = credits("3.3");
    check(rule, { proposal: { planned, referenceLoad } }, "cumple");
    check(
      rule,
      { proposal: { planned: credits("2.199999999999999999"), referenceLoad } },
      "no_cumple",
    );
    check(
      rule,
      { proposal: { planned } },
      "no_se_puede_comprobar",
      "missing_data",
    );
    check(
      rule,
      { proposal: { planned, referenceLoad: credits("0") } },
      "no_se_puede_comprobar",
      "missing_data",
    );
    check(
      rule,
      { proposal: { planned, referenceLoad: credits("3.3", "other") } },
      "no_se_puede_comprobar",
      "missing_conversion",
    );
  });
});

it("checks configured teaching periods and abstains for unknown periods or missing policy", () => {
  check(period, { periods: { mobility: "S1", teaching: "S1" } }, "cumple");
  check(period, { periods: { mobility: "anual", teaching: "S2" } }, "cumple");
  check(
    period,
    { periods: { mobility: "S1", teaching: "anual" } },
    "no_cumple",
  );
  check(
    period,
    { periods: { mobility: "S1", teaching: "desconocido" } },
    "no_se_puede_comprobar",
    "missing_data",
  );
  check(
    period,
    { periods: { mobility: "S2", teaching: "S1" } },
    "no_se_puede_comprobar",
    "period_not_defined",
  );
});

it("distinguishes accredited and declared languages, and unknown from an empty list", () => {
  const accredited = {
    type: "language",
    params: { evidence: "accredited", match: "any" },
  } as const;
  const all = {
    type: "language",
    params: { evidence: "declared_or_accredited", match: "all" },
  } as const;
  check(
    accredited,
    { languages: { teaching: ["en", "ja"], accredited: ["EN"] } },
    "cumple",
  );
  check(
    accredited,
    { languages: { teaching: ["en"], accredited: [], declared: ["en"] } },
    "no_cumple",
  );
  check(
    accredited,
    { languages: { teaching: ["en"], declared: ["en"] } },
    "no_se_puede_comprobar",
    "missing_data",
  );
  check(
    accredited,
    { languages: { accredited: ["en"] } },
    "no_se_puede_comprobar",
    "missing_data",
  );
  check(
    all,
    {
      languages: {
        teaching: ["en", "ja"],
        accredited: ["en"],
        declared: ["ja"],
      },
    },
    "cumple",
  );
  check(
    all,
    { languages: { teaching: ["en", "ja"], accredited: ["en"], declared: [] } },
    "no_cumple",
  );
  check(
    all,
    { languages: { teaching: ["en", "ja"], accredited: ["en"] } },
    "no_se_puede_comprobar",
    "missing_data",
  );
});

it("checks explicit exclusions and conditions without treating a missing category as excluded", () => {
  const categories = {
    type: "course_category",
    params: { categories: ["test-category"] },
  } satisfies RuleParameters;
  const conditional = {
    ...categories,
    params: { ...categories.params, condition: "test-condition" },
  };
  check(categories, { category: "other" }, "cumple");
  check(categories, { category: "test-category" }, "no_cumple");
  check(categories, {}, "no_se_puede_comprobar", "missing_data");
  check(
    conditional,
    { category: "test-category" },
    "no_se_puede_comprobar",
    "condition_unknown",
  );
  check(
    conditional,
    { category: "test-category", conditions: { "test-condition": true } },
    "cumple",
  );
  check(
    conditional,
    { category: "test-category", conditions: { "test-condition": false } },
    "no_cumple",
  );
});

describe("selects only applicable, sourced, published rule versions", () => {
  it.each(
    [
      [],
      [record(period, { validFrom: "2099-01-01" })],
      [record(period, { validUntil: "2030-09-30" })],
      [record(period, { status: "draft" })],
      [record(period, { centreId: "other" })],
      [record(period, { degreeId: "other" })],
      [record(period, { studyPlanId: "other" })],
      [record(period, { institutionId: "other" })],
      [record(period, { sourceQuote: " " })],
      [record(period, { sourceUrl: "https:///" })],
      [record(period, { params: {} as RuleRecord["params"] })],
    ].map((rules) => ({ rules })),
  )(
    "abstains for missing, expired, mismatched and invalid rules %#",
    ({ rules }) => {
      expect(evaluateRules(rules, context, ["period"])).toEqual([
        { ...noRule, type: "period" },
      ]);
    },
  );

  it("keeps all independently applicable rules and sorts them deterministically", () => {
    const ruleA = record(period, { id: "a" });
    const ruleB = record(period, {
      id: "b",
      centreId: "centre",
      validUntil: context.asOf,
    });
    const input = {
      ...context,
      scope: { institutionId: "test", centreId: "centre" },
      periods: { mobility: "S1", teaching: "S1" },
    };
    expect(
      evaluateRules([ruleB, ruleA], input, ["period"]).map(
        ({ ruleId }) => ruleId,
      ),
    ).toEqual(["a", "b"]);
    expect(evaluateRules([ruleB, ruleA], input, ["period"])).toEqual(
      evaluateRules([ruleA, ruleB], input, ["period"]),
    );
  });

  it("supersedes from the new version's start date and does not revive expired predecessors", () => {
    const prior = record(period);
    const next = record(period, {
      id: "rule-2",
      previousId: prior.id,
      validFrom: "2030-10-02",
      validUntil: "2030-10-03",
    });
    const evaluateAt = (asOf: string) =>
      evaluateRules([next, prior], { ...context, asOf }, ["period"])[0]?.ruleId;
    expect(evaluateAt("2030-10-01")).toBe(prior.id);
    expect(evaluateAt("2030-10-02")).toBe(next.id);
    expect(evaluateAt("2030-10-03")).toBe(next.id);
    expect(evaluateAt("2030-10-04")).toBeNull();
  });
});
