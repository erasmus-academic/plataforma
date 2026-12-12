import { describe, expect, it } from "vitest";
import {
  canonicalizeFingerprintInput,
  computeAnalysisFingerprint,
} from "./fingerprint.ts";
import { MemoryError } from "./types.ts";
import type { AnalysisFingerprintInput } from "./validation.ts";

const ORIGIN_A = "11111111-1111-4111-8111-111111111111";
const ORIGIN_B = "11111111-1111-4111-8111-111111111112";
const DEST_A = "22222222-2222-4222-8222-222222222221";
const DEST_B = "22222222-2222-4222-8222-222222222222";
const O_ED_1 = "33333333-3333-4333-8333-333333333331";
const O_ED_2 = "33333333-3333-4333-8333-333333333332";
const O_ED_3 = "33333333-3333-4333-8333-333333333333";
const D_ED_1 = "44444444-4444-4444-8444-444444444441";
const D_ED_2 = "44444444-4444-4444-8444-444444444442";
const D_ED_3 = "44444444-4444-4444-8444-444444444443";
const RULE_1 = "55555555-5555-4555-8555-555555555551";
const RULE_2 = "55555555-5555-4555-8555-555555555552";
const RULE_3 = "55555555-5555-4555-8555-555555555553";

const baseInput: AnalysisFingerprintInput = {
  originInstitutionId: ORIGIN_A,
  destinationInstitutionId: DEST_A,
  academicYear: "2026-27",
  period: "S1",
  originCourseEditionIds: [O_ED_1, O_ED_2],
  destinationCourseEditionIds: [D_ED_1, D_ED_2],
  ruleVersionIds: [RULE_1, RULE_2],
  similarityModelVersion: "multilingual-e5-small@1.0.0",
  llmModelVersion: "judge-model@2026-11",
  promptVersion: "prompt-v1",
  isPartial: false,
};

describe("computeAnalysisFingerprint", () => {
  it("isolates evaluations without accepting profile fields or aliasing historical memory", () => {
    const first = { ...baseInput, evaluationDigest: "a".repeat(64) };
    const second = { ...baseInput, evaluationDigest: "b".repeat(64) };
    expect(canonicalizeFingerprintInput(first).schemaVersion).toBe(2);
    expect(computeAnalysisFingerprint(first)).not.toBe(
      computeAnalysisFingerprint(baseInput),
    );
    expect(computeAnalysisFingerprint(first)).not.toBe(
      computeAnalysisFingerprint(second),
    );
    expect(() =>
      computeAnalysisFingerprint({ ...baseInput, evaluationDigest: "Inglés" }),
    ).toThrow(MemoryError);
    const profile = { ...first, studentLanguages: ["Inglés"] };
    expect(() => computeAnalysisFingerprint(profile)).toThrow(MemoryError);
  });

  it("produces a deterministic 64-char lowercase SHA-256 hex digest", () => {
    const first = computeAnalysisFingerprint(baseInput);
    const second = computeAnalysisFingerprint({ ...baseInput });

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).toBe(second);
  });

  it("is invariant to array ordering, duplicates, UUID case and trimmed whitespace", () => {
    const baseline = computeAnalysisFingerprint(baseInput);
    const reordered = computeAnalysisFingerprint({
      isPartial: false,
      promptVersion: "  prompt-v1  ",
      llmModelVersion: " judge-model@2026-11 ",
      similarityModelVersion: "  multilingual-e5-small@1.0.0 ",
      ruleVersionIds: [RULE_2.toUpperCase(), RULE_1, RULE_2],
      destinationCourseEditionIds: [D_ED_2, D_ED_1.toUpperCase(), D_ED_1],
      originCourseEditionIds: [O_ED_2, O_ED_1, O_ED_2.toUpperCase()],
      period: "S1",
      academicYear: " 2026-27 ",
      destinationInstitutionId: DEST_A.toUpperCase(),
      originInstitutionId: ORIGIN_A.toUpperCase(),
    });

    expect(reordered).toBe(baseline);
    expect(canonicalizeFingerprintInput(baseInput)).toEqual({
      schemaVersion: 1,
      originInstitutionId: ORIGIN_A,
      destinationInstitutionId: DEST_A,
      academicYear: "2026-27",
      period: "S1",
      originCourseEditionIds: [O_ED_1, O_ED_2],
      destinationCourseEditionIds: [D_ED_1, D_ED_2],
      ruleVersionIds: [RULE_1, RULE_2],
      similarityModelVersion: "multilingual-e5-small@1.0.0",
      llmModelVersion: "judge-model@2026-11",
      promptVersion: "prompt-v1",
      isPartial: false,
    });
  });

  it("changes whenever any institution, period, edition, rule, model, prompt or partial flag changes", () => {
    const baseline = computeAnalysisFingerprint(baseInput);

    const variants: Array<[string, AnalysisFingerprintInput]> = [
      ["originInstitutionId", { ...baseInput, originInstitutionId: ORIGIN_B }],
      [
        "destinationInstitutionId",
        { ...baseInput, destinationInstitutionId: DEST_B },
      ],
      ["academicYear", { ...baseInput, academicYear: "2027-28" }],
      ["period", { ...baseInput, period: "S2" }],
      [
        "originCourseEditionIds replaced",
        { ...baseInput, originCourseEditionIds: [O_ED_1, O_ED_3] },
      ],
      [
        "originCourseEditionIds subset",
        { ...baseInput, originCourseEditionIds: [O_ED_1] },
      ],
      [
        "destinationCourseEditionIds replaced",
        { ...baseInput, destinationCourseEditionIds: [D_ED_1, D_ED_3] },
      ],
      [
        "destinationCourseEditionIds empty",
        { ...baseInput, destinationCourseEditionIds: [] },
      ],
      [
        "ruleVersionIds replaced",
        { ...baseInput, ruleVersionIds: [RULE_1, RULE_3] },
      ],
      ["ruleVersionIds empty", { ...baseInput, ruleVersionIds: [] }],
      [
        "similarityModelVersion",
        { ...baseInput, similarityModelVersion: "multilingual-e5-small@1.1.0" },
      ],
      [
        "llmModelVersion",
        { ...baseInput, llmModelVersion: "judge-model@2026-12" },
      ],
      ["promptVersion changed", { ...baseInput, promptVersion: "prompt-v2" }],
      ["promptVersion null", { ...baseInput, promptVersion: null }],
      [
        "isPartial (AR-12 partial analysis)",
        {
          ...baseInput,
          isPartial: true,
          llmModelVersion: null,
          promptVersion: null,
        },
      ],
    ];

    const seen = new Set<string>([baseline]);
    for (const [label, variant] of variants) {
      const digest = computeAnalysisFingerprint(variant);
      expect(digest, `variant "${label}" must differ from baseline`).not.toBe(
        baseline,
      );
      expect(seen.has(digest), `variant "${label}" collided`).toBe(false);
      seen.add(digest);
    }
  });

  it("changes a partial analysis fingerprint when similarityModelVersion changes", () => {
    const partialV1 = computeAnalysisFingerprint({
      ...baseInput,
      isPartial: true,
      llmModelVersion: null,
      promptVersion: null,
      similarityModelVersion: "multilingual-e5-small@1.0.0",
    });
    const partialV2 = computeAnalysisFingerprint({
      ...baseInput,
      isPartial: true,
      llmModelVersion: null,
      promptVersion: null,
      similarityModelVersion: "multilingual-e5-small@2.0.0",
    });

    expect(partialV1).not.toBe(partialV2);
  });

  it("throws MemoryError('invalid_input') when partial coherence or schema fails", () => {
    expect(() =>
      computeAnalysisFingerprint({
        ...baseInput,
        isPartial: false,
        llmModelVersion: null,
      }),
    ).toThrow(MemoryError);

    expect(() =>
      computeAnalysisFingerprint({
        ...baseInput,
        isPartial: true,
        llmModelVersion: "judge-model@2026-11",
        promptVersion: null,
      }),
    ).toThrow(MemoryError);
  });
});
