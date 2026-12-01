import type { ExtractedCredits } from "./types.ts";

// Matches credit ranges like "1-4", "3 – 6", "2 to 5", "1 - 4 ECTS", "2 a 4".
const CREDIT_RANGE_PATTERN =
  /(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*(?:[-–—]|to|a)\s*(\d+(?:[.,]\d+)?)(?:$|[^\d.,])/i;

// Matches an exact decimal or integer number (dot or comma decimal separator).
const EXACT_DECIMAL_PATTERN = /\b(\d+(?:[.,]\d+)?)\b/g;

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

  if (CREDIT_RANGE_PATTERN.test(raw)) {
    return { ok: false, reason: "credit_range" };
  }

  const matches: string[] = [];
  EXACT_DECIMAL_PATTERN.lastIndex = 0;
  for (const match of raw.matchAll(EXACT_DECIMAL_PATTERN)) {
    const token = match[1];
    if (token) {
      matches.push(token.replace(",", "."));
    }
  }

  if (matches.length === 0) {
    return { ok: false, reason: "unparseable_credits" };
  }

  // Take the first exact decimal token (e.g. "6 ECTS (150 hours)" -> "6",
  // "4,35 ECTS" -> "4.35", "5.0 / 5.00 CFU" -> "5.0").
  const value = matches[0] as string;
  if (!/^\d+(?:\.\d+)?$/.test(value)) {
    return { ok: false, reason: "unparseable_credits" };
  }
  if (isZeroDecimal(value)) {
    return { ok: false, reason: "non_positive_credits" };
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
