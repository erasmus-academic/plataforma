import type {
  AnalysisFragmentInput,
  CitationVerificationResult,
  DiscardedClaim,
  RawClaimCandidate,
  VerifiedClaim,
} from "./analysis-types.ts";
import { isSafeAnalysisSourceUrl } from "./analysis-validation.ts";

const FORBIDDEN_ACADEMIC_TERM_RE =
  /\b(?:aprobad[oa]s?|convalidad[oa]s?|reconocid[oa]s?)\b/i;

// Symbols, list numbering and invisible fillers alone cannot identify a topic.
// Keep short names (R, π) and all scripts without changing the literal.
const HAS_TEXT = /(?!\p{Default_Ignorable_Code_Point})\p{L}/u;

/**
 * Checks whether a text contains prohibited academic endorsement wording
 * ("aprobado", "convalidado", "reconocido" and gender/number inflections).
 * The platform recommends; the university decides (D05, CV-02, AGENTS.md).
 */
export function containsForbiddenAcademicTerm(text: string): boolean {
  const normalized = text.normalize("NFD").replace(/\p{Diacritic}/gu, "");
  return FORBIDDEN_ACADEMIC_TERM_RE.test(normalized);
}

/**
 * Verifies every proposed claim literally against the stored, PII-free
 * fragments participating in the analysis (ARQUITECTURA invariant 6, I2-06a).
 *
 * Strict rules:
 * 1. The quote and its explanation must each contain a non-ignorable letter.
 * 2. `fragmentId` must exist in `fragmentsById` (never fabricated or outside
 *    the analysis editions).
 * 3. `fragment.text.includes(quotedText)` must hold literally (verbatim
 *    substring match — paraphrased or altered quotes are discarded).
 * 4. `rationale` must be non-empty and free of prohibited academic terms
 *    ("aprobado", "convalidado", "reconocido").
 * 5. Verified claims are deduplicated deterministically by
 *    `(fragmentId, quotedText)`.
 */
export function verifyLiteralCitations(
  claims: readonly RawClaimCandidate[],
  fragmentsById: ReadonlyMap<string, AnalysisFragmentInput>,
): CitationVerificationResult {
  const verified: VerifiedClaim[] = [];
  const discarded: DiscardedClaim[] = [];
  const seenKeys = new Set<string>();

  for (const claim of claims) {
    const fragmentId = claim.fragmentId.trim().toLowerCase();
    const quotedText = claim.quotedText;
    const trimmedQuote = quotedText.trim();
    const rationale = claim.rationale.trim();

    if (!HAS_TEXT.test(quotedText)) {
      discarded.push({
        fragmentId,
        quotedText,
        reason: "empty_quote",
      });
      continue;
    }

    if (!HAS_TEXT.test(rationale)) {
      discarded.push({
        fragmentId,
        quotedText: trimmedQuote,
        reason: "empty_rationale",
      });
      continue;
    }

    if (containsForbiddenAcademicTerm(rationale)) {
      discarded.push({
        fragmentId,
        quotedText: trimmedQuote,
        reason: "forbidden_wording",
      });
      continue;
    }

    const fragment = fragmentsById.get(fragmentId);
    if (!fragment) {
      discarded.push({
        fragmentId,
        quotedText: trimmedQuote,
        reason: "unknown_fragment",
      });
      continue;
    }

    // Strict literal substring verification against the stored fragment text.
    if (!fragment.text.includes(quotedText)) {
      discarded.push({
        fragmentId,
        quotedText: trimmedQuote,
        reason: "not_literal_substring",
      });
      continue;
    }

    const dedupeKey = `${fragment.id}\0${quotedText}`;
    if (seenKeys.has(dedupeKey)) {
      continue;
    }
    seenKeys.add(dedupeKey);

    verified.push({
      fragmentId: fragment.id,
      quotedText,
      rationale,
      sourceUrl:
        fragment.sourceUrl && isSafeAnalysisSourceUrl(fragment.sourceUrl)
          ? fragment.sourceUrl
          : null,
    });
  }

  return { verified, discarded };
}
