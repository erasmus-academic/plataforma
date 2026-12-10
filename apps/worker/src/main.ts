import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { createErrorReporter } from "@ea/error-reporting";
import {
  closeJobs,
  drain,
  enqueue,
  identityPruneExpired,
  systemPing,
} from "@ea/jobs";
import {
  buildValueIndicatorsJobPayload,
  mobilityValueIndicatorsReportJob,
} from "@ea/mobility";
import { sourcePurgeOriginalsJob } from "@ea/sources";
import { handlers } from "./handlers.ts";
import { log } from "./log.ts";
import { parseWorkerArgs } from "./options.ts";
import { createShutdownHandler } from "./shutdown.ts";
import {
  parseSourceSyncTargets,
  type SyncedSourceTarget,
  syncConfiguredSourceTargets,
  verifyConfiguredSourceTargets,
} from "./uam-pilot-batch.ts";

const WATCH_INTERVAL_MS = 5_000;

const reporter = await createErrorReporter(process.env.SENTRY_DSN, "worker");
const stopping = new AbortController();

const jobHandlers = reporter
  ? handlers.map((handler) => ({
      ...handler,
      async handle(...args: Parameters<typeof handler.handle>) {
        try {
          await handler.handle(...args);
        } catch (error) {
          reporter.capture(error);
          throw error;
        }
      },
    }))
  : handlers;

const shutdown = createShutdownHandler({
  log,
  stop: async () => {
    stopping.abort();
    try {
      await closeJobs();
    } catch (error) {
      reporter?.capture(error);
      throw error;
    } finally {
      await reporter?.flush();
    }
  },
  exit: (code) => process.exit(code),
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => void shutdown(signal));
}

async function drainOnce(): Promise<void> {
  const result = await drain(jobHandlers, {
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
  const options = parseWorkerArgs(process.argv.slice(2));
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
    const queued = await enqueue(identityPruneExpired, {});
    log("info", "identity.prune_expired queued", {
      jobId: queued.enqueued ? queued.jobId : null,
    });
    const purge = await enqueue(sourcePurgeOriginalsJob, {});
    log("info", "sources.purge_originals queued", {
      jobId: purge.enqueued ? purge.jobId : null,
    });
    const indicators = await enqueue(
      mobilityValueIndicatorsReportJob,
      buildValueIndicatorsJobPayload(),
    );
    log("info", "mobility.value_indicators_report queued", {
      jobId: indicators.enqueued ? indicators.jobId : null,
    });

    let syncedSourceTargets: SyncedSourceTarget[] = [];
    const rawSyncTargets = process.env.SOURCE_SYNC_TARGETS;
    if (rawSyncTargets && rawSyncTargets.trim().length > 0) {
      try {
        const targets = parseSourceSyncTargets(rawSyncTargets);
        syncedSourceTargets = await syncConfiguredSourceTargets(targets, {
          log,
        });
      } catch (error) {
        reporter?.capture(error);
        log("error", "sources.uam_batch.sync_failed", {
          error: error instanceof Error ? error.name : "unknown",
        });
      }
    }

    await drainOnce();

    if (syncedSourceTargets.length > 0) {
      try {
        await verifyConfiguredSourceTargets(syncedSourceTargets, { log });
      } catch (error) {
        reporter?.capture(error);
        log("error", "sources.uam_batch.verify_failed", {
          error: error instanceof Error ? error.name : "unknown",
        });
      }
    }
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
  reporter?.capture(error);
  // Only the error class: messages could carry connection details.
  log("error", "worker failed", {
    error: error instanceof Error ? error.name : "unknown",
  });
  await closeJobs().catch(() => {});
  process.exitCode = 1;
} finally {
  if (!stopping.signal.aborted) await reporter?.flush();
}
