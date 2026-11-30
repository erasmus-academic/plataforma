import { randomUUID } from "node:crypto";
import { closeJobs, enqueue, systemPing } from "@ea/jobs";
import { log } from "../log.ts";

// Usage: pnpm jobs:ping  (queues one system.ping; the worker runs it)
try {
  const result = await enqueue(systemPing, { token: randomUUID() });
  log("info", "system.ping queued", {
    jobId: result.enqueued ? result.jobId : null,
  });
} catch (error) {
  log("error", "command failed", {
    error: error instanceof Error ? error.name : "unknown",
  });
  process.exitCode = 1;
} finally {
  await closeJobs();
}
