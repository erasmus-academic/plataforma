import { defineJob } from "@ea/jobs";
import { z } from "zod";

/**
 * Background job for fetching one registered source (I1-05).
 * A directed recovery also carries the attempt to revalidate. Both paths
 * share the original per-source singleton key.
 */
export const sourceFetchJob = defineJob(
  "sources.fetch",
  z.strictObject({
    sourceId: z.uuid().toLowerCase(),
    recoverAttemptId: z.uuid().toLowerCase().optional(),
  }),
  {
    retryLimit: 3,
    retryDelaySeconds: 30,
    retryDelayMaxSeconds: 600,
  },
  "sourceId",
);

/**
 * Background job for extracting structured fields and PII-free fragments from
 * one downloaded capture (I1-06). Directed jobs carry the committed attempt
 * and its source. Both paths use the same per-capture singleton key.
 */
export const sourceExtractJob = defineJob(
  "sources.extract",
  z
    .strictObject({
      captureId: z.uuid().toLowerCase(),
      recoverySourceId: z.uuid().toLowerCase().optional(),
      recoveryAttemptId: z.uuid().toLowerCase().optional(),
    })
    .refine(
      ({ recoverySourceId, recoveryAttemptId }) =>
        Boolean(recoverySourceId) === Boolean(recoveryAttemptId),
      { message: "Directed extraction requires both recovery identifiers" },
    ),
  {
    retryLimit: 3,
    retryDelaySeconds: 15,
    retryDelayMaxSeconds: 300,
  },
  "captureId",
);

export const sourcePurgeOriginalsJob = defineJob(
  "sources.purge_originals",
  z.object({}),
  { retryLimit: 2, retryDelaySeconds: 10, retryDelayMaxSeconds: 120 },
);
