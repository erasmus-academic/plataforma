import { createHash } from "node:crypto";
import { type CanonicalFingerprintPayload, MemoryError } from "./types.ts";
import {
  type AnalysisFingerprintInput,
  analysisFingerprintInput,
} from "./validation.ts";

function canonicalizeUuidList(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Validates and normalizes the inputs of an academic analysis into a canonical,
 * order-independent structure suitable for deterministic hashing (I2-07, AR-12).
 */
export function canonicalizeFingerprintInput(
  input: AnalysisFingerprintInput,
): CanonicalFingerprintPayload {
  const parsed = analysisFingerprintInput.safeParse(input);
  if (!parsed.success) {
    throw new MemoryError(
      "invalid_input",
      "Invalid analysis fingerprint input",
    );
  }
  const value = parsed.data;
  return {
    schemaVersion: value.evaluationDigest ? 2 : 1,
    ...(value.evaluationDigest
      ? { evaluationDigest: value.evaluationDigest }
      : {}),
    originInstitutionId: value.originInstitutionId,
    destinationInstitutionId: value.destinationInstitutionId,
    academicYear: value.academicYear,
    period: value.period,
    originCourseEditionIds: canonicalizeUuidList(value.originCourseEditionIds),
    destinationCourseEditionIds: canonicalizeUuidList(
      value.destinationCourseEditionIds,
    ),
    ruleVersionIds: canonicalizeUuidList(value.ruleVersionIds),
    similarityModelVersion: value.similarityModelVersion,
    llmModelVersion: value.llmModelVersion,
    promptVersion: value.promptVersion,
    isPartial: value.isPartial,
  };
}

/**
 * Computes a deterministic 64-character lowercase SHA-256 hex digest over all
 * academic inputs, rule versions, similarity model version, LLM/prompt versions
 * and partial-mode flag. Any version change or mode change produces a distinct
 * fingerprint (D04, AR-12, I2-07).
 */
export function computeAnalysisFingerprint(
  input: AnalysisFingerprintInput,
): string {
  const canonical = canonicalizeFingerprintInput(input);
  return createHash("sha256")
    .update(JSON.stringify(canonical), "utf8")
    .digest("hex");
}
