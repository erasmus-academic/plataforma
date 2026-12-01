import { defineJob } from "@ea/jobs";
import { z } from "zod";

/**
 * Background job for fetching one registered source (I1-05).
 * Payload carries only the source id (no URLs, texts or personal data).
 */
export const sourceFetchJob = defineJob(
  "sources.fetch",
  z.object({ sourceId: z.string().uuid() }),
  {
    retryLimit: 3,
    retryDelaySeconds: 30,
    retryDelayMaxSeconds: 600,
  },
);

/**
 * Background job for extracting structured fields and PII-free fragments from
 * one downloaded capture (I1-06). Payload carries only identifiers.
 */
export const sourceExtractJob = defineJob(
  "sources.extract",
  z.object({ captureId: z.string().uuid() }),
  {
    retryLimit: 3,
    retryDelaySeconds: 15,
    retryDelayMaxSeconds: 300,
  },
);

export const sourcePurgeOriginalsJob = defineJob(
  "sources.purge_originals",
  z.object({}),
  { retryLimit: 2, retryDelaySeconds: 10, retryDelayMaxSeconds: 120 },
);
