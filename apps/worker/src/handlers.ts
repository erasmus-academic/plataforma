import { getFileStore } from "@ea/files";
import { pruneExpiredIdentityData } from "@ea/identity";
import {
  enqueue,
  handleJob,
  identityPruneExpired,
  type JobHandler,
  systemFilesCheck,
  systemPing,
} from "@ea/jobs";
import {
  type ConnectorFetchOptions,
  type ExtractCaptureWithConnectorOptions,
  extractCaptureWithConnector,
  fetchRegisteredSourceWithConnector,
  purgeOriginals,
  sourceExtractJob,
  sourceFetchJob,
  sourcePurgeOriginalsJob,
} from "@ea/sources";
import { log } from "./log.ts";

export class FilesCheckError extends Error {
  override name = "FilesCheckError";
}

export type WorkerHandlerOptions = {
  /** Overrides for deterministic local-server tests; production uses strict defaults. */
  sourceFetch?: ConnectorFetchOptions;
  sourceExtract?: ExtractCaptureWithConnectorOptions;
};

/** Builds every job handler the worker knows how to run. */
export function createHandlers(
  options: WorkerHandlerOptions = {},
): readonly JobHandler[] {
  return [
    // Idempotent: it only writes a log line.
    handleJob(systemPing, async (payload, context) => {
      log("info", "system.ping done", {
        jobId: context.jobId,
        attempt: context.attempt,
        token: payload.token,
      });
    }),
    // Idempotent: storage is content-addressed, so a rerun stores nothing new.
    handleJob(systemFilesCheck, async (payload, context) => {
      const files = getFileStore();
      const marker = new TextEncoder().encode(
        `ea-files-check ${payload.token}\n`,
      );
      const key = await files.put(marker);
      const back = await files.get(key);
      if (!(await files.exists(key)) || back.byteLength !== marker.byteLength) {
        throw new FilesCheckError("stored file could not be read back");
      }
      log("info", "system.files_check done", {
        jobId: context.jobId,
        attempt: context.attempt,
        fileKey: key,
      });
    }),
    // Idempotent retention cleanup of expired auth/rate-limit rows (S-07).
    handleJob(identityPruneExpired, async (_payload, context) => {
      const result = await pruneExpiredIdentityData();
      log("info", "identity.prune_expired done", {
        jobId: context.jobId,
        attempt: context.attempt,
        ...result,
      });
    }),
    // Respectful source capture using the source's registered connector (I1-09).
    // Chains `sources.extract` with identifier-only payload when a new capture is stored.
    handleJob(sourceFetchJob, async (payload, context) => {
      const result = await fetchRegisteredSourceWithConnector(
        payload.sourceId,
        options.sourceFetch,
      );
      let extractJobId: string | null = null;
      if (
        result.outcome === "downloaded" &&
        result.storedNewCapture &&
        result.captureId
      ) {
        const queued = await enqueue(sourceExtractJob, {
          captureId: result.captureId,
        });
        extractJobId = queued.enqueued ? queued.jobId : null;
      }
      log("info", "sources.fetch done", {
        jobId: context.jobId,
        attempt: context.attempt,
        sourceId: payload.sourceId,
        outcome: result.outcome,
        captureId: result.captureId,
        storedNewCapture: result.storedNewCapture,
        extractJobId,
      });
    }),
    // Deterministic, idempotent extraction and PII removal for one capture (I1-06 / I1-09).
    handleJob(sourceExtractJob, async (payload, context) => {
      const result = await extractCaptureWithConnector(
        payload.captureId,
        options.sourceExtract,
      );
      log("info", "sources.extract done", {
        jobId: context.jobId,
        attempt: context.attempt,
        captureId: payload.captureId,
        extractionId: result.extraction.id,
        connectorId: result.connectorId,
        fragmentCount: result.fragments.length,
        piiRemovedCount: result.extraction.piiRemovedCount,
        needsReview: result.extraction.qualityReport.needsReview,
        reused: result.reused,
      });
    }),
    handleJob(sourcePurgeOriginalsJob, async (_payload, context) => {
      const result = await purgeOriginals();
      log("info", "sources.purge_originals done", {
        jobId: context.jobId,
        attempt: context.attempt,
        ...result,
      });
    }),
  ];
}

/** Default production job handlers with strict SSRF and rate-limit defaults. */
export const handlers: readonly JobHandler[] = createHandlers();
