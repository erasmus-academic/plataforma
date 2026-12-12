import { setTimeout as sleep } from "node:timers/promises";
import { createPool } from "@ea/db";
import { drain } from "@ea/jobs";
import {
  buildUamGuideUrl,
  buildUrjcGuideUrl,
  type ConnectorFetchOptions,
  type ExtractCaptureWithConnectorOptions,
  fetchOriginGuideIfPending,
  listSourceSummaries,
  parseUamGuideUrl,
  parseUrjcGuideUrl,
  sourceExtractJob,
  sourceFetchJob,
  UAM_CONNECTOR_ID,
} from "@ea/sources";
import { z } from "zod";
import { createHandlers } from "./handlers.ts";
import {
  type OriginGuideManifest,
  validateOriginGuidePlans,
} from "./origin-guide-manifest.ts";
import { createOriginHostRateLimiter } from "./origin-host-cadence.ts";
import {
  canRecoverGuideAttempt,
  type EnqueueGuideOutcome,
  enqueueBatchGuides,
  failPilotBatch,
  inspectOneGuide,
  summarizeEnqueueCounts,
  validateBatchDatabaseUrl,
} from "./pilot-batch-core.ts";
import { resolveUamInstitution, UAM_BATCH_SPEC } from "./uam-pilot-batch.ts";
import { resolveUrjcInstitution, URJC_BATCH_SPEC } from "./urjc-pilot-batch.ts";

const BATCH_PRIORITY = -10;
const BATCH_LOCK = "ea.sources.origin-guide-batch";

export class OriginGuideBatchBusyError extends Error {
  override name = "OriginGuideBatchBusyError";
}

type RecoveryStage =
  | {
      kind: "fetch";
      attemptId: string;
      jobId: string;
      options?: ConnectorFetchOptions;
    }
  | {
      kind: "extract";
      attemptId: string;
      captureId: string;
      options?: ExtractCaptureWithConnectorOptions;
    };

/** Recheck the attempt and policy under the locks held through this stage. */
export function recoverOriginGuide(sourceId: string, stage: RecoveryStage) {
  const jobId = stage.kind === "fetch" ? stage.jobId : stage.attemptId;
  return fetchOriginGuideIfPending(
    sourceId,
    jobId,
    async (src, tx) => {
      const uam = src.connector === UAM_CONNECTOR_ID;
      const spec = uam ? UAM_BATCH_SPEC : URJC_BATCH_SPEC;
      const params = uam
        ? parseUamGuideUrl(src.url)
        : parseUrjcGuideUrl(src.url);
      if (!params) return false;
      const sigma = "formFields" in params;
      const url = sigma ? buildUamGuideUrl(params) : buildUrjcGuideUrl(params);
      const code = sigma
        ? params.formFields._codAsignatura
        : params.subjectCode;
      if (!code || url !== src.url) return false;
      const [summary] = await listSourceSummaries([url], tx);
      if (summary?.source.id !== sourceId) return false;
      const institution = await (uam
        ? resolveUamInstitution()
        : resolveUrjcInstitution());
      const state = await inspectOneGuide(
        {
          guideUrl: url,
          code,
          title: "",
          courseYear: null,
          credits: null,
          period: null,
          language: null,
        },
        spec,
        institution.id,
        new Map([[url, summary]]),
        new Set(),
        new Map(),
        true,
        tx,
      );
      if (
        stage.kind === "fetch" &&
        canRecoverGuideAttempt(state, spec.connectorId, stage.attemptId)
      )
        return "fetch";
      // Only resume the download committed by this job. A later source
      // attempt, extraction, purge or review must not be overridden.
      const { lastAttempt, capture, latestCapture, review } = state;
      if (
        state.policy.ok &&
        !state.extraction &&
        lastAttempt?.id === jobId &&
        lastAttempt.outcome === "downloaded" &&
        capture?.status === "downloaded" &&
        lastAttempt.captureId === capture.captureId &&
        latestCapture?.id === capture.captureId &&
        !capture.originalPurged &&
        review?.latestDecision === "pending" &&
        review.decidedAt === null
      )
        return { resumeCaptureId: capture.captureId };
      return false;
    },
    stage.kind === "fetch"
      ? stage.options
      : {
          ...stage.options,
          extractPendingCaptureId: stage.captureId,
        },
  );
}

async function withBatchLock<T>(
  databaseUrl: string,
  run: (lockSignal: AbortSignal) => Promise<T>,
) {
  const pool = createPool(databaseUrl);
  try {
    const client = await pool.connect();
    const connected = new AbortController();
    client.on("error", () =>
      connected.abort(new Error("Origin guide batch lost its database lock")),
    );
    try {
      const { rows } = await client.query<{ locked: boolean }>(
        "select pg_try_advisory_lock(hashtextextended($1, 0)) as locked",
        [BATCH_LOCK],
      );
      if (!rows[0]?.locked)
        throw new OriginGuideBatchBusyError("Another origin batch is running");
      const result = await run(connected.signal);
      connected.signal.throwIfAborted();
      return result;
    } finally {
      // Discard the connection so PostgreSQL releases the session lock, even on failure.
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}

export type OriginGuideBatchOptions = {
  command: "preflight" | "enqueue" | "run";
  cursor?: string;
  limit: number;
  maxJobs: number;
  budgetSeconds: number;
  retryFailed?: boolean;
  recoverAttemptId?: string;
  signal?: AbortSignal;
};

export async function executeOriginGuideBatch(
  input: { manifest: OriginGuideManifest; digest: string },
  options: OriginGuideBatchOptions,
  sourceFetch: ConnectorFetchOptions = {},
) {
  const entries = validateOriginGuidePlans(input.manifest);
  if (
    options.recoverAttemptId !== undefined &&
    (options.command !== "enqueue" ||
      options.retryFailed ||
      options.cursor !== undefined ||
      entries.length !== 1 ||
      !z.uuid().safeParse(options.recoverAttemptId).success)
  ) {
    failPilotBatch(
      "--recover-attempt requires enqueue, one canonical guide and one attempt UUID, without a cursor or --retry-failed",
    );
  }
  const cursor = options.cursor
    ? /^([a-f0-9]{64}):(\d{1,8})$/.exec(options.cursor)
    : null;
  const offset = cursor ? Number(cursor[2]) : 0;
  if (
    options.cursor &&
    (!cursor || cursor[1] !== input.digest || offset >= entries.length)
  ) {
    failPilotBatch(
      "Cursor does not belong to this manifest or is past the last entry",
    );
  }
  const page = entries.slice(offset, offset + options.limit);
  const nextCursor = (count: number) =>
    offset + count < entries.length
      ? `${input.digest}:${offset + count}`
      : null;
  const scope = {
    manifestSha256: input.digest,
    plans: input.manifest.plans.length,
    associations: input.manifest.plans.reduce(
      (sum, plan) => sum + plan.guides.length,
      0,
    ),
    guides: entries.length,
    incidents: input.manifest.plans.reduce(
      (sum, plan) => sum + plan.incidents.length,
      0,
    ),
    offset,
    pageSize: page.length,
  };
  if (options.command === "preflight") {
    return {
      ...scope,
      counts: null,
      drain: null,
      budgetExhausted: false,
      nextCursor: nextCursor(page.length),
    };
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) failPilotBatch("DATABASE_URL is required");
  validateBatchDatabaseUrl(databaseUrl, false);
  const timeout = AbortSignal.timeout(options.budgetSeconds * 1000);
  return withBatchLock(databaseUrl, async (lockSignal) => {
    const signal = AbortSignal.any([
      timeout,
      lockSignal,
      ...(options.signal ? [options.signal] : []),
    ]);
    const outcomes: EnqueueGuideOutcome[] = [];
    for (const connector of new Set(page.map((entry) => entry.connectorId))) {
      if (signal.aborted) break;
      const uam = connector === UAM_CONNECTOR_ID;
      const institution = await (uam
        ? resolveUamInstitution()
        : resolveUrjcInstitution());
      outcomes.push(
        ...(await enqueueBatchGuides({
          spec: uam ? UAM_BATCH_SPEC : URJC_BATCH_SPEC,
          institutionId: institution.id,
          guides: page
            .filter((entry) => entry.connectorId === connector)
            .map((entry) => entry.guide),
          options: {
            allowPrivateAddresses: false,
            refresh: false,
            retryFailed: options.retryFailed ?? false,
            recoverAttemptId: options.recoverAttemptId?.toLowerCase(),
            retryUnavailable: false,
            jobPriority: BATCH_PRIORITY,
            signal,
          },
        })),
      );
    }

    let drained: Awaited<ReturnType<typeof drain>> | null = null;
    if (options.command === "run" && !signal.aborted) {
      const network = sourceFetch.fetchFn ?? fetch;
      const handlers = createHandlers({
        sourceFetch: {
          ...sourceFetch,
          maxAttempts: sourceFetch.maxAttempts ?? 1,
          rateLimiter:
            sourceFetch.rateLimiter ?? createOriginHostRateLimiter(signal),
          fetchFn: (url, init) => {
            signal.throwIfAborted();
            return network(url, {
              ...init,
              signal: init?.signal
                ? AbortSignal.any([signal, init.signal])
                : signal,
            });
          },
          sleep:
            sourceFetch.sleep ?? ((ms) => sleep(ms, undefined, { signal })),
        },
        sourceExtract: { files: sourceFetch.files },
        sourceExtractPriority: BATCH_PRIORITY,
      }).filter(
        ({ job }) =>
          job.name === sourceFetchJob.name ||
          job.name === sourceExtractJob.name,
      );
      drained = await drain(handlers, {
        maxJobs: options.maxJobs,
        priority: BATCH_PRIORITY,
        signal,
      });
    }
    return {
      ...scope,
      counts: summarizeEnqueueCounts(outcomes),
      drain: drained,
      budgetExhausted: signal.aborted,
      nextCursor: nextCursor(outcomes.length),
    };
  });
}
