import type { ExtractedCredits } from "./types.ts";

// Matches credit ranges like "1-4", "3 – 6", "2 to 5", "1 - 4 ECTS", "2 a 4".
const CREDIT_RANGE_PATTERN =
  /^\d+(?:[.,]\d+)?\s*(?:[-–—]|\b(?:to|a)\b)\s*\d+(?:[.,]\d+)?\b/i;

// Match the whole token, including a sign or a missing leading zero, before validating it.
const CREDIT_TOKEN_PATTERN = /(?<![\w.,])[-−]?(?:\d+(?:[.,]\d+)?|[.,]\d+)\b/;

const CREDIT_SYSTEM_PATTERNS: { pattern: RegExp; system: string }[] = [
  { pattern: /\bCFU\b/i, system: "CFU" },
  { pattern: /\bECTS\b/i, system: "ECTS" },
  { pattern: /\b(?:hp|h[oö]gskolepo[aä]ng)\b/i, system: "hp" },
  {
    pattern: /\b(?:credit\s+points?|leistungspunkte|CP|LP)\b/i,
    system: "CP",
  },
  { pattern: /\bCATS\b/i, system: "CATS" },
];

export type CreditParseResult =
  | { ok: true; credits: ExtractedCredits }
  | {
      ok: false;
      reason: "credit_range" | "non_positive_credits" | "unparseable_credits";
    };

function detectCreditSystem(raw: string, defaultSystem?: string): string {
  for (const { pattern, system } of CREDIT_SYSTEM_PATTERNS) {
    if (pattern.test(raw)) return system;
  }
  return defaultSystem ?? "unknown";
}

function isZeroDecimal(exactValue: string): boolean {
  return /^0+(?:\.0+)?$/.test(exactValue);
}

/**
 * Parses credits as an exact decimal string + credit system (never float).
 * Preserves decimal precision such as "1,1" -> "1.1" and "4,35" -> "4.35".
 * Rejects ambiguous ranges (e.g. "1-4") so the capture enters `in_review`.
 */
export function parseExactCredits(
  rawInput: string,
  defaultSystem?: string,
): CreditParseResult {
  const raw = rawInput.trim();
  if (!raw) {
    return { ok: false, reason: "unparseable_credits" };
  }

  const token = CREDIT_TOKEN_PATTERN.exec(raw);
  if (!token) {
    return { ok: false, reason: "unparseable_credits" };
  }
  if (CREDIT_RANGE_PATTERN.test(raw.slice(token.index))) {
    return { ok: false, reason: "credit_range" };
  }

  // Take the first exact decimal token (e.g. "6 ECTS (150 hours)" -> "6",
  // "4,35 ECTS" -> "4.35", "5.0 / 5.00 CFU" -> "5.0").
  const value = token[0].replace(",", ".");
  if (/^[-−]/.test(value) || isZeroDecimal(value)) {
    return { ok: false, reason: "non_positive_credits" };
  }
  if (!/^\d+(?:\.\d+)?$/.test(value)) {
    return { ok: false, reason: "unparseable_credits" };
  }

  return {
    ok: true,
    credits: {
      value,
      system: detectCreditSystem(raw, defaultSystem),
      raw,
    },
  };
}
