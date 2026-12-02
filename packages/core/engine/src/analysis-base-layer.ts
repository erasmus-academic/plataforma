import type { RuleRecord } from "@ea/institutions";
import type { MobilityPeriod } from "@ea/mobility";
import type {
  AnalysisEditionInput,
  AnalysisRuleScope,
  AnalysisRuleVerdict,
  BaseLayerCandidate,
  BaseLayerExcludedCourse,
  BaseLayerResult,
  ProposedBlockInput,
} from "./analysis-types.ts";
import { DEFAULT_ANALYSIS_TOP_K } from "./analysis-types.ts";
import {
  evaluateLanguageCompatibility,
  evaluatePeriodCompatibility,
} from "./compatibility.ts";
import { classifyScreenedCourse } from "./screening.ts";

function tokenizeAcademicText(text: string): Set<string> {
  const normalized = text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  const tokens = normalized.split(/[^a-z0-9]+/g);
  const result = new Set<string>();
  for (const token of tokens) {
    if (token.length >= 3) {
      result.add(token);
    }
  }
  return result;
}

function editionSearchText(edition: AnalysisEditionInput): string {
  return [
    edition.title,
    edition.contents ?? "",
    edition.learningOutcomes ?? "",
  ].join(" ");
}

/**
 * Deterministic, zero-network lexical Jaccard similarity between two academic
 * texts in `[0, 1]`. Serves as the I2-06a placeholder for the I2-05
 * multilingual embedding ranker (AR-16).
 */
export function computeLexicalSimilarity(
  leftText: string,
  rightText: string,
): number {
  const leftTokens = tokenizeAcademicText(leftText);
  const rightTokens = tokenizeAcademicText(rightText);
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;

  let intersection = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      intersection += 1;
    }
  }
  const union = leftTokens.size + rightTokens.size - intersection;
  if (union === 0) return 0;
  return Math.round((intersection / union) * 1_000_000) / 1_000_000;
}

export type SelectBaseLayerCandidatesInput = {
  originEditions: readonly AnalysisEditionInput[];
  destinationEditions: readonly AnalysisEditionInput[];
  rules: readonly RuleRecord[];
  asOf: string;
  scope: AnalysisRuleScope;
  mobilityPeriod: MobilityPeriod;
  studentLanguages: readonly string[];
  accreditedLanguages?: readonly string[];
  topK?: number;
};

/**
 * Runs the reproducible, zero-external-call base layer (ADR-020, AR-12):
 * 1. Filters destination editions ONLY by period and language when data is
 *    known and a sourced institutional rule declares them incompatible.
 *    Unknown data is NEVER excluded (`no_confirmado` stays eligible).
 * 2. Credits NEVER filter individual candidate courses (they apply at block
 *    and proposal level).
 * 3. Ranks eligible candidates deterministically by syllabus similarity and
 *    selects the top K candidates for LLM judgment (or partial-mode output).
 */
export function selectBaseLayerCandidates(
  input: SelectBaseLayerCandidatesInput,
): BaseLayerResult {
  const topK = Math.max(1, input.topK ?? DEFAULT_ANALYSIS_TOP_K);
  const originTexts = input.originEditions.map(editionSearchText);
  const combinedOriginText = originTexts.join(" ");

  const allCandidates: BaseLayerCandidate[] = [];
  const excludedByRule: BaseLayerExcludedCourse[] = [];
  const evaluatedRuleIds = new Set<string>();

  for (const edition of input.destinationEditions) {
    const period = evaluatePeriodCompatibility({
      rules: input.rules,
      asOf: input.asOf,
      scope: input.scope,
      mobilityPeriod: input.mobilityPeriod,
      teachingPeriod: edition.periodNormalized,
    });
    const language = evaluateLanguageCompatibility({
      rules: input.rules,
      asOf: input.asOf,
      scope: input.scope,
      teachingLanguages: edition.languages,
      declaredLanguages: input.studentLanguages,
      accreditedLanguages: input.accreditedLanguages,
    });

    const periodVerdicts: AnalysisRuleVerdict[] = period.citations.map((c) => {
      evaluatedRuleIds.add(c.ruleId);
      return {
        ruleId: c.ruleId,
        type: c.type,
        verdict: c.verdict,
        ...(c.reason ? { reason: c.reason } : {}),
        sourceUrl: c.sourceUrl,
        sourceQuote: c.sourceQuote,
      };
    });
    const languageVerdicts: AnalysisRuleVerdict[] = language.citations.map(
      (c) => {
        evaluatedRuleIds.add(c.ruleId);
        return {
          ruleId: c.ruleId,
          type: c.type,
          verdict: c.verdict,
          ...(c.reason ? { reason: c.reason } : {}),
          sourceUrl: c.sourceUrl,
          sourceQuote: c.sourceQuote,
        };
      },
    );

    const screeningStatus = classifyScreenedCourse(period, language);
    if (screeningStatus === "excluida_por_norma") {
      excludedByRule.push({
        editionId: edition.editionId,
        code: edition.code,
        periodVerdicts,
        languageVerdicts,
      });
      continue;
    }

    const destText = editionSearchText(edition);
    let maxPairScore = computeLexicalSimilarity(combinedOriginText, destText);
    for (const originText of originTexts) {
      const score = computeLexicalSimilarity(originText, destText);
      if (score > maxPairScore) {
        maxPairScore = score;
      }
    }

    allCandidates.push({
      edition,
      screeningStatus,
      similarityScore: maxPairScore,
      periodVerdicts,
      languageVerdicts,
    });
  }

  allCandidates.sort((left, right) => {
    if (left.similarityScore !== right.similarityScore) {
      return right.similarityScore - left.similarityScore;
    }
    if (left.screeningStatus !== right.screeningStatus) {
      return left.screeningStatus === "candidata" ? -1 : 1;
    }
    if (left.edition.code !== right.edition.code) {
      return left.edition.code < right.edition.code ? -1 : 1;
    }
    if (left.edition.editionId !== right.edition.editionId) {
      return left.edition.editionId < right.edition.editionId ? -1 : 1;
    }
    return 0;
  });

  return {
    topCandidates: allCandidates.slice(0, topK),
    allCandidates,
    excludedByRule,
    evaluatedRuleIds: [...evaluatedRuleIds].sort(),
  };
}

/**
 * Builds deterministic, disjoint `sin_evaluar` block proposals for partial mode
 * (AI disabled, budget exceeded, or provider unavailable; AR-12).
 * Each block carries an explicit "parecido de temario, sin evaluar" note and
 * zero LLM claims.
 */
export function buildPartialModeProposals(
  originEditions: readonly AnalysisEditionInput[],
  candidates: readonly BaseLayerCandidate[],
): ProposedBlockInput[] {
  if (originEditions.length === 0 || candidates.length === 0) {
    return [];
  }

  const orderedOrigins = [...originEditions].sort((a, b) =>
    a.code !== b.code
      ? a.code < b.code
        ? -1
        : 1
      : a.editionId < b.editionId
        ? -1
        : Number(a.editionId > b.editionId),
  );
  const usedDestinationIds = new Set<string>();
  const proposals: ProposedBlockInput[] = [];

  for (const origin of orderedOrigins) {
    const originText = editionSearchText(origin);
    let bestCandidate: BaseLayerCandidate | null = null;
    let bestScore = -1;

    for (const candidate of candidates) {
      if (usedDestinationIds.has(candidate.edition.editionId)) continue;
      const pairScore = computeLexicalSimilarity(
        originText,
        editionSearchText(candidate.edition),
      );
      if (
        bestCandidate === null ||
        pairScore > bestScore ||
        (pairScore === bestScore &&
          candidate.edition.code < bestCandidate.edition.code)
      ) {
        bestCandidate = candidate;
        bestScore = pairScore;
      }
    }

    if (!bestCandidate) break;
    usedDestinationIds.add(bestCandidate.edition.editionId);
    proposals.push({
      originCourseEditionIds: [origin.editionId],
      destinationCourseEditionIds: [bestCandidate.edition.editionId],
      proposedStatus: "sin_evaluar",
      claims: [],
      doubts: [
        {
          code: "partial_mode_unassessed",
          message:
            "Parecido de temario, sin evaluar: ordenación preliminar sin evaluación de IA.",
          sourceUrl: bestCandidate.edition.sourceUrl,
        },
      ],
    });
  }

  return proposals;
}
