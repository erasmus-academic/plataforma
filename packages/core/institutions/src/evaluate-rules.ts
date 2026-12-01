import { z } from "zod";
import {
  academicPeriod,
  creditAmount,
  decimalUnits,
  type RuleParameters,
  type RuleType,
  ratio,
  ruleParameters,
  ruleTypes,
} from "./rule-parameters.ts";
import type { RuleRecord } from "./rules.ts";
import { ruleEvidence } from "./validation.ts";

type Credits = { amount: string; system: string };
type Conversion = z.infer<typeof conversionSchema>;
type Scope = {
  institutionId: string;
  centreId?: string | null;
  degreeId?: string | null;
  studyPlanId?: string | null;
};

export type RuleEvaluationInput = {
  asOf: string;
  scope: Scope;
  block?: { origin?: Credits | null; destination?: Credits | null };
  proposal?: { planned?: Credits | null; referenceLoad?: Credits | null };
  creditConversions?: readonly Conversion[];
  conditions?: Readonly<Record<string, boolean | null>>;
  periods?: { mobility?: string | null; teaching?: string | null };
  languages?: {
    teaching?: readonly string[] | null;
    accredited?: readonly string[] | null;
    declared?: readonly string[] | null;
  };
  category?: string | null;
};

type Verdict = "cumple" | "no_cumple" | "no_se_puede_comprobar";
type Reason =
  | "missing_data"
  | "missing_conversion"
  | "condition_unknown"
  | "exception_met"
  | "period_not_defined";
type Outcome = { verdict: Verdict; reason?: Reason };
type RuleResult = Outcome & {
  ruleId: string;
  type: RuleType;
  sourceQuote: string;
  sourceUrl: string;
};
export type RuleVerdict =
  | RuleResult
  | {
      ruleId: null;
      type: RuleType;
      sourceQuote: null;
      sourceUrl: null;
      verdict: "no_se_puede_comprobar";
      reason: "no_applicable_sourced_rule";
    };

const conversionSchema = ruleEvidence.extend({
  fromSystem: z.string().min(1),
  toSystem: z.string().min(1),
  ...ratio,
});
const creditSchema = z.object({
  amount: creditAmount,
  system: z.string().trim().min(1),
});
type Rational = { numerator: bigint; denominator: bigint };

function inSystem(
  credits: Credits,
  system: string,
  conversions: readonly Conversion[],
): Rational | null {
  const units = decimalUnits(credits.amount);
  if (credits.system === system) return { numerator: units, denominator: 1n };

  let result: Rational | null = null;
  for (const candidate of conversions) {
    if (
      candidate.fromSystem !== credits.system ||
      candidate.toSystem !== system
    )
      continue;
    const conversion = conversionSchema.safeParse(candidate);
    if (!conversion.success) continue;
    const numerator = units * BigInt(conversion.data.numerator);
    const denominator = BigInt(conversion.data.denominator);
    if (
      result !== null &&
      numerator * result.denominator !== result.numerator * denominator
    )
      return null;
    result = { numerator, denominator };
  }
  return result;
}

const unknown = (reason: Reason): Outcome => ({
  verdict: "no_se_puede_comprobar",
  reason,
});
const verdict = (ok: boolean): Outcome => ({
  verdict: ok ? "cumple" : "no_cumple",
});

function condition(input: RuleEvaluationInput, name: string): boolean | null {
  return input.conditions && Object.hasOwn(input.conditions, name)
    ? (input.conditions[name] ?? null)
    : null;
}

function evaluateOne(
  rule: RuleParameters,
  input: RuleEvaluationInput,
): Outcome {
  const conversions = input.creditConversions ?? [];
  switch (rule.type) {
    case "block_credits": {
      const { system, tolerance, exception } = rule.params;
      const origin = creditSchema.safeParse(input.block?.origin);
      const destination = creditSchema.safeParse(input.block?.destination);
      if (!origin.success || !destination.success)
        return unknown("missing_data");
      const left = inSystem(origin.data, system, conversions);
      const right = inSystem(destination.data, system, conversions);
      if (!left || !right) return unknown("missing_conversion");
      const denominator = left.denominator * right.denominator;
      const delta =
        left.numerator * right.denominator - right.numerator * left.denominator;
      const difference = delta < 0n ? -delta : delta;
      if (difference <= decimalUnits(tolerance) * denominator)
        return verdict(true);
      if (
        !exception ||
        difference > decimalUnits(exception.tolerance) * denominator
      )
        return verdict(false);
      const met = condition(input, exception.condition);
      if (met === null) return unknown("condition_unknown");
      return met
        ? { verdict: "cumple", reason: "exception_met" }
        : verdict(false);
    }
    case "minimum_load": {
      const planned = creditSchema.safeParse(input.proposal?.planned);
      if (!planned.success) return unknown("missing_data");
      if (rule.params.mode === "credits") {
        const amount = inSystem(planned.data, rule.params.system, conversions);
        if (!amount) return unknown("missing_conversion");
        return verdict(
          amount.numerator >=
            decimalUnits(rule.params.minimum) * amount.denominator,
        );
      }
      const reference = creditSchema.safeParse(input.proposal?.referenceLoad);
      if (!reference.success || decimalUnits(reference.data.amount) === 0n)
        return unknown("missing_data");
      const amount = inSystem(planned.data, reference.data.system, conversions);
      if (!amount) return unknown("missing_conversion");
      return verdict(
        amount.numerator * BigInt(rule.params.denominator) >=
          decimalUnits(reference.data.amount) *
            BigInt(rule.params.numerator) *
            amount.denominator,
      );
    }
    case "period": {
      const mobility = academicPeriod.safeParse(input.periods?.mobility);
      const teaching = academicPeriod.safeParse(input.periods?.teaching);
      if (!mobility.success || !teaching.success)
        return unknown("missing_data");
      const compatible = rule.params.compatible[mobility.data];
      return compatible
        ? verdict(compatible.includes(teaching.data))
        : unknown("period_not_defined");
    }
    case "language": {
      const { teaching, accredited, declared } = input.languages ?? {};
      if (!teaching?.length || teaching.some((language) => !language.trim()))
        return unknown("missing_data");
      const useDeclared = rule.params.evidence === "declared_or_accredited";
      const available = new Set(
        [...(accredited ?? []), ...(useDeclared ? (declared ?? []) : [])].map(
          (language) => language.trim().toLowerCase(),
        ),
      );
      const matches = teaching.map((language) =>
        available.has(language.trim().toLowerCase()),
      );
      const compatible =
        rule.params.match === "any"
          ? matches.some(Boolean)
          : matches.every(Boolean);
      if (!compatible && (!accredited || (useDeclared && !declared)))
        return unknown("missing_data");
      return verdict(compatible);
    }
    case "course_category": {
      if (!input.category?.trim()) return unknown("missing_data");
      if (!rule.params.categories.includes(input.category))
        return verdict(true);
      if (!rule.params.condition) return verdict(false);
      const met = condition(input, rule.params.condition);
      return met === null ? unknown("condition_unknown") : verdict(met);
    }
  }
}

function matchesScope(rule: RuleRecord, scope: Scope): boolean {
  return (
    rule.institutionId === scope.institutionId &&
    (rule.centreId === null || rule.centreId === scope.centreId) &&
    (rule.degreeId === null || rule.degreeId === scope.degreeId) &&
    (rule.studyPlanId === null || rule.studyPlanId === scope.studyPlanId)
  );
}

/** Accepts the full history, or records whose versions have already been resolved. */
export function evaluateRules(
  rules: readonly RuleRecord[],
  input: RuleEvaluationInput,
  types: readonly RuleType[] = ruleTypes,
): RuleVerdict[] {
  const asOfValid = z.iso.date().safeParse(input.asOf).success;
  const started = asOfValid
    ? rules.filter(
        (rule) =>
          rule.status === "published" &&
          matchesScope(rule, input.scope) &&
          rule.validFrom <= input.asOf,
      )
    : [];
  const superseded = new Set(started.map((rule) => rule.previousId));
  const results: RuleVerdict[] = [];
  for (const type of new Set(types)) {
    const sourced: RuleResult[] = [];
    for (const rule of started) {
      if (
        rule.type !== type ||
        superseded.has(rule.id) ||
        (rule.validUntil !== null && rule.validUntil < input.asOf)
      )
        continue;
      const evidence = ruleEvidence.safeParse(rule);
      const parameters = ruleParameters.safeParse(rule);
      if (!evidence.success || !parameters.success) continue;
      sourced.push({
        ...evaluateOne(parameters.data, input),
        ruleId: rule.id,
        type,
        sourceQuote: rule.sourceQuote,
        sourceUrl: rule.sourceUrl,
      });
    }
    if (sourced.length) {
      results.push(
        ...sourced.sort((left, right) =>
          left.ruleId < right.ruleId ? -1 : Number(left.ruleId > right.ruleId),
        ),
      );
    } else {
      results.push({
        ruleId: null,
        type,
        sourceQuote: null,
        sourceUrl: null,
        verdict: "no_se_puede_comprobar",
        reason: "no_applicable_sourced_rule",
      });
    }
  }
  return results;
}
