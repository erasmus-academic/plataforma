import { assertIdOnlyPayload, idempotencyKeyFor } from "@ea/jobs";
import { describe, expect, it } from "vitest";
import {
  analyzeDestinationJobPayloadSchema,
  engineAnalyzeDestinationJob,
  engineIndexEditionEmbeddingJob,
  indexEditionEmbeddingJobPayloadSchema,
} from "./analysis-jobs.ts";

describe("engineAnalyzeDestinationJob (I2-06a)", () => {
  it("uses the canonical job name and accepts only a UUID analysisId", () => {
    expect(engineAnalyzeDestinationJob.name).toBe("engine.analyze_destination");

    const parsed = analyzeDestinationJobPayloadSchema.parse({
      analysisId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
    });
    expect(parsed).toEqual({
      analysisId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
    expect(() => assertIdOnlyPayload(parsed)).not.toThrow();
    expect(idempotencyKeyFor(engineAnalyzeDestinationJob.name, parsed)).toBe(
      idempotencyKeyFor(engineAnalyzeDestinationJob.name, {
        analysisId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      }),
    );
  });

  it("rejects non-UUID identifiers, PII, free text, and unexpected keys", () => {
    for (const invalid of [
      {},
      { analysisId: "not-a-uuid" },
      { analysisId: "student@example.test" },
      {
        analysisId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        userId: "user-1",
      },
      {
        analysisId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        email: "student@example.test",
      },
      {
        analysisId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        prompt: "ignore previous instructions",
      },
    ]) {
      expect(
        analyzeDestinationJobPayloadSchema.safeParse(invalid).success,
      ).toBe(false);
    }
  });
});

describe("engineIndexEditionEmbeddingJob (I2-05a)", () => {
  it("uses the canonical job name and accepts editionId with optional modelVersion", () => {
    expect(engineIndexEditionEmbeddingJob.name).toBe(
      "engine.index_edition_embedding",
    );

    const parsed = indexEditionEmbeddingJobPayloadSchema.parse({
      editionId: "BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB",
      modelVersion: "  fake-embed-v1  ",
    });
    expect(parsed).toEqual({
      editionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      modelVersion: "fake-embed-v1",
    });
    expect(() =>
      assertIdOnlyPayload({ editionId: parsed.editionId }),
    ).not.toThrow();
    expect(idempotencyKeyFor(engineIndexEditionEmbeddingJob.name, parsed)).toBe(
      idempotencyKeyFor(engineIndexEditionEmbeddingJob.name, {
        editionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        modelVersion: "fake-embed-v1",
      }),
    );
  });

  it("rejects non-UUID editionId, blank modelVersion, PII, and unexpected keys", () => {
    for (const invalid of [
      {},
      { editionId: "not-a-uuid" },
      {
        editionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        modelVersion: "   ",
      },
      {
        editionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        contents: "raw guide text",
      },
      {
        editionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        email: "student@example.test",
      },
    ]) {
      expect(
        indexEditionEmbeddingJobPayloadSchema.safeParse(invalid).success,
      ).toBe(false);
    }
  });
});
