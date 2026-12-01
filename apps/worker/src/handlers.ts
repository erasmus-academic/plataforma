import { getFileStore } from "@ea/files";
import { pruneExpiredIdentityData } from "@ea/identity";
import {
  handleJob,
  identityPruneExpired,
  type JobHandler,
  systemFilesCheck,
  systemPing,
} from "@ea/jobs";
import { purgeOriginals, sourcePurgeOriginalsJob } from "@ea/sources";
import { log } from "./log.ts";

export class FilesCheckError extends Error {
  override name = "FilesCheckError";
}

/** Every job type the worker knows how to run. */
export const handlers: readonly JobHandler[] = [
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
  handleJob(sourcePurgeOriginalsJob, async (_payload, context) => {
    const result = await purgeOriginals();
    log("info", "sources.purge_originals done", {
      jobId: context.jobId,
      attempt: context.attempt,
      ...result,
    });
  }),
];
