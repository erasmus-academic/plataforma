import { randomUUID } from "node:crypto";
import { closeJobs, enqueue, systemJobs } from "@ea/jobs";
import { log } from "../log.ts";

// Usage: pnpm jobs:smoke
// Queues one of each system test job; the worker runs them. Prints one JSON
// line per job with its id, for `pnpm jobs:status`.
try {
  for (const job of systemJobs) {
    const result = await enqueue(job, { token: randomUUID() });
    log("info", "smoke job queued", {
      job: job.name,
      jobId: result.enqueued ? result.jobId : null,
    });
  }
} catch (error) {
  log("error", "command failed", {
    error: error instanceof Error ? error.name : "unknown",
  });
  process.exitCode = 1;
} finally {
  await closeJobs();
}
