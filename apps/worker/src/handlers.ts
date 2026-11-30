import { handleJob, type JobHandler, systemPing } from "@ea/jobs";
import { log } from "./log.ts";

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
];
