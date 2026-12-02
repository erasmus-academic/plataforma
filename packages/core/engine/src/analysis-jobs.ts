import { defineJob } from "@ea/jobs";
import { z } from "zod";
import { analysisIdSchema } from "./analysis-validation.ts";

/**
 * Strict, identifier-only payload for `engine.analyze_destination` (I2-06a).
 * Contains only `analysisId` (UUID); never free text, guide contents or PII.
 */
export const analyzeDestinationJobPayloadSchema = z
  .object({
    analysisId: analysisIdSchema,
  })
  .strict();

export type AnalyzeDestinationJobPayload = z.output<
  typeof analyzeDestinationJobPayloadSchema
>;

/**
 * Idempotent background job that executes one queued destination analysis
 * (`engine.analysis`), integrates with `@ea/memory` and `@ea/ai-port`, and
 * persists verified blocks, citations and doubts (I2-06a).
 */
export const engineAnalyzeDestinationJob = defineJob(
  "engine.analyze_destination",
  analyzeDestinationJobPayloadSchema,
  { retryLimit: 2, retryDelaySeconds: 10, retryDelayMaxSeconds: 120 },
);
