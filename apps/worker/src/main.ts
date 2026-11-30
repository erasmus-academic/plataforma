import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { closeJobs, drain, enqueue, systemPing } from "@ea/jobs";
import { handlers } from "./handlers.ts";
import { log } from "./log.ts";
import { parseWorkerArgs } from "./options.ts";
import { createShutdownHandler } from "./shutdown.ts";

const WATCH_INTERVAL_MS = 5_000;

const options = parseWorkerArgs(process.argv.slice(2));
const stopping = new AbortController();

const shutdown = createShutdownHandler({
  log,
  stop: async () => {
    stopping.abort();
    await closeJobs();
  },
  exit: (code) => process.exit(code),
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => void shutdown(signal));
}

async function drainOnce(): Promise<void> {
  const result = await drain(handlers, {
    signal: stopping.signal,
    onJobDone: (event) =>
      log(event.outcome === "completed" ? "info" : "error", "job finished", {
        queue: event.queue,
        jobId: event.jobId,
        attempt: event.attempt,
        outcome: event.outcome,
        error: event.error ?? null,
      }),
  });
  log("info", "queues drained", result);
}

async function run(): Promise<void> {
  log("info", "worker started", {
    pid: process.pid,
    node: process.version,
    mode: options.mode,
  });
  if (options.enqueuePing) {
    const queued = await enqueue(systemPing, { token: randomUUID() });
    log("info", "system.ping queued", {
      jobId: queued.enqueued ? queued.jobId : null,
    });
  }
  if (options.mode === "drain") {
    await drainOnce();
    return;
  }
  while (!stopping.signal.aborted) {
    await drainOnce();
    await sleep(WATCH_INTERVAL_MS, undefined, {
      signal: stopping.signal,
    }).catch(() => {});
  }
}

try {
  await run();
  if (!stopping.signal.aborted) {
    await closeJobs();
    log("info", "worker finished");
  }
} catch (error) {
  // Only the error class: messages could carry connection details.
  log("error", "worker failed", {
    error: error instanceof Error ? error.name : "unknown",
  });
  await closeJobs().catch(() => {});
  process.exitCode = 1;
}
