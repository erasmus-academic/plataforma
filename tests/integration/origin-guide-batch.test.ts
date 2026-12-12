import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { closeDb } from "@ea/db";
import { localFileStore } from "@ea/files";
import { closeJobs, drain, enqueue, getJobInfo } from "@ea/jobs";
import {
  buildUamGuideUrl,
  buildUamListingUrl,
  buildUrjcGuideUrl,
  type ConnectorFetchOptions,
  fetchSource,
  HostRateLimiter,
  listCapturesForSource,
  listExtractionsForCapture,
  listFetchAttemptsForSource,
  listReviewQueue,
  PostgresHostRateLimiter,
  RAW_BYTES_NORMALIZER_VERSION,
  RobotsCache,
  recordCaptureReview,
  registerSource,
  sourceExtractJob,
  sourceFetchJob,
  UAM_CONNECTOR_ID,
  UAM_LEGAL_NOTICE_URL,
  UAM_MIN_INTERVAL_SECONDS,
  UAM_NORMALIZER_VERSION,
  URJC_CONNECTOR_ID,
  URJC_NORMALIZER_VERSION,
  updateSourceStatus,
} from "@ea/sources";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createHandlers } from "../../apps/worker/src/handlers.ts";
import {
  executeOriginGuideBatch,
  OriginGuideBatchBusyError,
} from "../../apps/worker/src/origin-guide-batch.ts";
import { parseOriginGuideManifest } from "../../apps/worker/src/origin-guide-manifest.ts";
import { getBoss } from "../../packages/base/jobs/src/queue.ts";
import { buildSyntheticPdf } from "../../packages/core/sources/src/extraction/test-pdf.ts";
import { closeSql, sql } from "./helpers.ts";

const institutionId = randomUUID();
const year = "2026-27";
const center = "896";
const digest = "a".repeat(64);
const options = {
  command: "run",
  limit: 1,
  maxJobs: 1,
  budgetSeconds: 30,
} as const;
let filesRoot: string;

function plan(planCode: string, subjectCode: string) {
  const listingUrl = buildUamListingUrl({
    academicYear: year,
    centreCode: center,
    planCode,
  });
  return {
    connectorId: UAM_CONNECTOR_ID,
    academicYear: year,
    centerCode: center,
    planCode,
    listingUrl,
    expectedCount: 1,
    incidents: [],
    evidence: { url: listingUrl, quote: `Lista ficticia del plan ${planCode}` },
    guides: [
      {
        code: subjectCode,
        title: "Materia inventada",
        guideUrl: buildUamGuideUrl({
          formFields: {
            _codAsignatura: subjectCode,
            _anoAcademico: "2026",
            _centroDesc: center,
            _codigoPlan: planCode,
            idiomaPais: "es.ES",
            entradaPublica: "true",
          },
        }),
      },
    ],
  };
}

const firstPlan = plan("781", "909001");
const secondPlan = plan("782", "909002");
const outsidePlan = plan("783", "909003");
const input = {
  digest,
  manifest: parseOriginGuideManifest({
    version: 1,
    plans: [firstPlan, secondPlan],
  }),
};
const guideUrlFor = (fixture: ReturnType<typeof plan>) =>
  fixture.guides[0]?.guideUrl ?? "";

function fakeGuide(code: string) {
  return `<html lang="es"><body><div id="pilles">
    <h2>${code} - Materia inventada</h2>
    <h3>1.5. Semestre</h3><p>Primer semestre</p>
    <h3>1.6. Número de créditos ECTS</h3><p>6.0</p>
    <h3>1.7. Idioma</h3><p>Español</p>
    <h3>1.11. Coordinador/a de la asignatura</h3><p>Persona Ficticia, fixture@example.test</p>
    <h3>1.12.1. Resultados de aprendizaje</h3><p>Explicar un tema de prueba.</p>
    <h3>1.13. Contenidos del programa</h3><p>Tema de prueba con evidencia.</p>
    </div></body></html>`;
}

beforeAll(async () => {
  filesRoot = await mkdtemp(join(tmpdir(), "ea-origin-guides-it-"));
  await sql().query(
    `INSERT INTO institutions.institution
    (id, code, name, country, website, source_url, source_quote)
    VALUES ($1, 'ORIGIN-BATCH-FIXTURE', 'Institución de prueba', 'España', 'https://www.uam.es', 'https://example.test', 'Ficha ficticia')`,
    [institutionId],
  );
});

afterAll(async () => {
  await sql().query("DELETE FROM institutions.institution WHERE id = $1", [
    institutionId,
  ]);
  await closeSql();
  await closeJobs();
  await closeDb();
  await rm(filesRoot, { recursive: true, force: true });
});

it("imports bounded pages, excludes concurrent sessions and resumes extraction without redownloading", async () => {
  const unrelated = await registerSource({
    institutionId,
    url: guideUrlFor(outsidePlan),
    kind: "html",
    connector: UAM_CONNECTOR_ID,
    legalNoticeUrl: UAM_LEGAL_NOTICE_URL,
  });
  const ordinaryJob = await enqueue(sourceFetchJob, { sourceId: unrelated.id });
  if (!ordinaryJob.enqueued)
    throw new Error("Ordinary fixture job was not queued");

  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const posted: string[] = [];
  const deps: ConnectorFetchOptions = {
    files: localFileStore(filesRoot),
    rateLimiter: new HostRateLimiter({ sleep: async () => {} }),
    robotsCache: new RobotsCache(),
    lookupAddresses: async () => ["1.1.1.1"],
    fetchFn: async (target, init) => {
      const url = new URL(String(target));
      if (url.pathname === "/robots.txt")
        return new Response("User-agent: *\nAllow: /\n");
      const code = new URLSearchParams(String(init?.body)).get(
        "_codAsignatura",
      );
      if (code !== "909001" && code !== "909002")
        throw new Error("Unexpected request for fixture");
      posted.push(code);
      if (code === "909001") {
        entered.resolve();
        await release.promise;
      }
      return new Response(fakeGuide(code), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  };
  const running = executeOriginGuideBatch(input, options, deps);
  try {
    await Promise.race([
      entered.promise,
      running.then(() => {
        throw new Error("Capture did not reach fixture");
      }),
    ]);
    await expect(
      executeOriginGuideBatch(input, { ...options, command: "enqueue" }, deps),
    ).rejects.toBeInstanceOf(OriginGuideBatchBusyError);
  } finally {
    release.resolve();
  }
  const first = await running;
  expect(first).toMatchObject({
    nextCursor: `${digest}:1`,
    counts: { enqueuedFetch: 1 },
    drain: { completed: 1, failed: 0 },
  });
  expect(posted).toEqual(["909001"]);
  expect((await getJobInfo(sourceFetchJob, ordinaryJob.jobId))?.status).toBe(
    "queued",
  );
  await sql().query("DELETE FROM jobs.job WHERE id = $1", [ordinaryJob.jobId]);

  // Simulate termination after committing the original and before enqueuing extraction.
  await sql().query(
    `DELETE FROM jobs.job WHERE name = 'sources.extract' AND data->>'captureId' IN (
    SELECT c.id::text FROM sources.capture c JOIN sources.source s ON s.id = c.source_id
    WHERE s.url = $1)`,
    [guideUrlFor(firstPlan)],
  );
  const restored = await executeOriginGuideBatch(input, options, deps);
  expect(restored).toMatchObject({
    counts: { enqueuedExtract: 1, enqueuedFetch: 0 },
    drain: { completed: 1, failed: 0 },
  });
  expect(posted).toEqual(["909001"]);

  const stopped = await executeOriginGuideBatch(
    input,
    { ...options, cursor: `${digest}:1`, signal: AbortSignal.abort() },
    deps,
  );
  expect(stopped).toMatchObject({
    budgetExhausted: true,
    nextCursor: `${digest}:1`,
    counts: { enqueuedFetch: 0 },
  });
  const last = await executeOriginGuideBatch(
    input,
    { ...options, cursor: `${digest}:1`, maxJobs: 2 },
    deps,
  );
  expect(last).toMatchObject({
    nextCursor: null,
    drain: { completed: 2, failed: 0 },
  });
  const repeated = await executeOriginGuideBatch(
    input,
    { ...options, limit: 2, maxJobs: 4 },
    deps,
  );
  expect(repeated).toMatchObject({
    counts: { alreadyCapturedAndExtracted: 2 },
    drain: { completed: 0, failed: 0 },
  });
  expect(posted).toEqual(["909001", "909002"]);

  const persisted = await sql().query(
    `SELECT c.id, c.normalized_text_sha256, e.extracted_fields
    FROM sources.source s JOIN sources.capture c ON c.source_id = s.id
    JOIN sources.extraction e ON e.capture_id = c.id WHERE s.url = ANY($1)
    ORDER BY e.extracted_fields->>'code'`,
    [[guideUrlFor(firstPlan), guideUrlFor(secondPlan)]],
  );
  expect(persisted.rows).toHaveLength(2);
  expect(persisted.rows.map((row) => row.extracted_fields.code)).toEqual([
    "909001",
    "909002",
  ]);
  expect(
    persisted.rows.every((row) =>
      /^[a-f0-9]{64}$/.test(row.normalized_text_sha256),
    ),
  ).toBe(true);
  const reviewed = await listReviewQueue(undefined, undefined, [
    guideUrlFor(firstPlan),
    guideUrlFor(secondPlan),
  ]);
  expect(reviewed.map((row) => row.id).sort()).toEqual(
    persisted.rows.map((row) => row.id).sort(),
  );
  expect(
    reviewed.every(
      (row) => row.decision === null || row.decision === "in_review",
    ),
  ).toBe(true);
  const evidence = await sql().query(
    `SELECT text FROM sources.fragment f JOIN sources.extraction e ON e.id = f.extraction_id
    WHERE e.capture_id = ANY($1)`,
    [persisted.rows.map((row) => row.id)],
  );
  expect(JSON.stringify(evidence.rows)).not.toMatch(
    /fixture@example\.test|Persona Ficticia/i,
  );
});

it("recovers a single retained raw response without refreshing usable or unrelated guides", async () => {
  const code = "909005";
  const guide = plan("785", code);
  const batch = {
    digest,
    manifest: parseOriginGuideManifest({ version: 1, plans: [guide] }),
  };
  const enqueueOnly = { ...options, command: "enqueue" } as const;
  const missing = { ...enqueueOnly, recoverAttemptId: randomUUID() };
  await expect(executeOriginGuideBatch(batch, missing)).rejects.toThrow(
    "registered source",
  );
  const src = await registerSource({
    institutionId,
    url: guideUrlFor(guide),
    kind: "html",
    connector: UAM_CONNECTOR_ID,
    minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
    legalNoticeUrl: UAM_LEGAL_NOTICE_URL,
  });
  const methods: string[] = [];
  let originalKey: string | null = null;
  const lockFree: boolean[] = [];
  const html = fakeGuide(code).replace(
    "</body>",
    '<img src="data:image/png;base64,' +
      "a".repeat(6 * 1024 * 1024) +
      '"></body>',
  );
  const deps: ConnectorFetchOptions = {
    files: localFileStore(filesRoot),
    robotsCache: new RobotsCache(),
    rateLimiter: new HostRateLimiter({ sleep: async () => {} }),
    lookupAddresses: async () => ["1.1.1.1"],
    fetchFn: async (target, init) => {
      if (new URL(String(target)).pathname === "/robots.txt")
        return new Response("User-agent: *\nAllow: /\n");
      methods.push(init?.method ?? "GET");
      if (originalKey) {
        const { rows } = await sql().query<{ available: boolean }>(
          "SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS available",
          [originalKey],
        );
        lockFree.push(rows[0]?.available ?? true);
      }
      return new Response(html, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  };
  const legacy = await fetchSource({ ...deps, sourceId: src.id });
  expect(legacy.normalizerVersion).toBe(RAW_BYTES_NORMALIZER_VERSION);
  originalKey = legacy.fileKey;
  if (!legacy.captureId) throw new Error("Missing raw capture");
  const [attempt] = await listFetchAttemptsForSource(src.id);
  if (!attempt) throw new Error("Missing fetch attempt");
  await expect(executeOriginGuideBatch(batch, missing, deps)).rejects.toThrow(
    "no longer eligible",
  );
  expect(
    await executeOriginGuideBatch(
      batch,
      { ...enqueueOnly, retryFailed: true },
      deps,
    ),
  ).toMatchObject({
    counts: { alreadyAttempted: 1, enqueuedFetch: 0, enqueuedExtract: 0 },
  });
  const directed = { ...enqueueOnly, recoverAttemptId: attempt.id };
  expect(await executeOriginGuideBatch(batch, directed, deps)).toMatchObject({
    counts: { enqueuedFetch: 1 },
    drain: null,
  });
  expect(await executeOriginGuideBatch(batch, directed, deps)).toMatchObject({
    counts: { duplicateFetch: 1 },
    drain: null,
  });
  expect(methods).toEqual(["GET"]);
  expect(
    await executeOriginGuideBatch(batch, { ...options, maxJobs: 2 }, deps),
  ).toMatchObject({
    counts: { alreadyAttempted: 1 },
    drain: { completed: 2, failed: 0 },
  });
  expect(methods).toEqual(["GET", "POST"]);
  expect(lockFree).toEqual([false]);
  const captures = await listCapturesForSource(src.id);
  expect(captures).toHaveLength(2);
  const [current, original] = captures;
  expect(original).toMatchObject({
    id: legacy.captureId,
    normalizerVersion: RAW_BYTES_NORMALIZER_VERSION,
    fileSha256: legacy.fileSha256,
  });
  expect(current).toMatchObject({
    fileSha256: legacy.fileSha256,
    normalizerVersion: UAM_NORMALIZER_VERSION,
  });
  expect(current?.normalizedTextSha256).not.toBe(
    original?.normalizedTextSha256,
  );
  expect(await listExtractionsForCapture(legacy.captureId)).toHaveLength(0);
  if (!current) throw new Error("Missing recovered capture");
  expect(await listExtractionsForCapture(current.id)).toMatchObject([
    { extractedFields: { code } },
  ]);
  await expect(executeOriginGuideBatch(batch, directed, deps)).rejects.toThrow(
    "no longer eligible",
  );
  const [latest] = await listFetchAttemptsForSource(src.id);
  if (!latest) throw new Error("Missing recovery attempt");
  await expect(
    executeOriginGuideBatch(
      batch,
      { ...directed, recoverAttemptId: latest.id },
      deps,
    ),
  ).rejects.toThrow("no longer eligible");
  expect(await executeOriginGuideBatch(batch, options, deps)).toMatchObject({
    drain: { completed: 0, failed: 0 },
  });
  expect(methods).toHaveLength(2);
});

it("revalidates a queued recovery after a review instead of requesting the guide again", async () => {
  const fixture = plan("787", "909007");
  const batch = {
    digest,
    manifest: parseOriginGuideManifest({ version: 1, plans: [fixture] }),
  };
  const src = await registerSource({
    institutionId,
    url: guideUrlFor(fixture),
    kind: "html",
    connector: UAM_CONNECTOR_ID,
    minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
    legalNoticeUrl: UAM_LEGAL_NOTICE_URL,
  });
  let requests = 0;
  const deps: ConnectorFetchOptions = {
    files: localFileStore(filesRoot),
    robotsCache: new RobotsCache(),
    rateLimiter: new HostRateLimiter({ sleep: async () => {} }),
    lookupAddresses: async () => ["1.1.1.1"],
    fetchFn: async (target) => {
      requests++;
      if (new URL(String(target)).pathname === "/robots.txt")
        return new Response("User-agent: *\nAllow: /\n");
      return new Response(fakeGuide("909007"), {
        headers: { "content-type": "text/html" },
      });
    },
  };
  const legacy = await fetchSource({ ...deps, sourceId: src.id });
  const [attempt] = await listFetchAttemptsForSource(src.id);
  if (!legacy.captureId || !attempt) throw new Error("Missing raw fixture");
  const before = requests;
  const directed = {
    ...options,
    command: "enqueue",
    recoverAttemptId: attempt.id.toUpperCase(),
  } as const;
  expect(await executeOriginGuideBatch(batch, directed, deps)).toMatchObject({
    counts: { enqueuedFetch: 1 },
  });
  expect(await enqueue(sourceFetchJob, { sourceId: src.id })).toEqual({
    enqueued: false,
    reason: "duplicate",
  });
  const queued = await sql().query(
    "SELECT data FROM jobs.job WHERE name='sources.fetch' AND data->>'sourceId'=$1",
    [src.id],
  );
  expect(queued.rows).toEqual([
    { data: { sourceId: src.id, recoverAttemptId: attempt.id } },
  ]);
  await recordCaptureReview({
    captureId: legacy.captureId,
    decision: "in_review",
  });
  expect(await executeOriginGuideBatch(batch, options, deps)).toMatchObject({
    drain: { completed: 1, failed: 0 },
  });
  expect(requests).toBe(before);
  expect(await listFetchAttemptsForSource(src.id)).toEqual([attempt]);
  expect(await listCapturesForSource(src.id)).toMatchObject([
    { id: legacy.captureId },
  ]);
  await expect(executeOriginGuideBatch(batch, directed, deps)).rejects.toThrow(
    "no longer eligible",
  );
});

it.each([
  { code: "909008", change: "none" },
  { code: "909018", change: "review" },
  { code: "909028", change: "newer capture" },
  { code: "909038", change: "policy after dispatch" },
  { code: "909048", change: "rejection after dispatch" },
  { code: "909058", change: "reconcile before retry" },
  { code: "909068", change: "reconcile before pause" },
  { code: "909078", change: "reconcile before rejection" },
])(
  "resumes a committed directed capture only while pending after enqueue fails ($change)",
  async ({ code, change }) => {
    const fixture = plan("788", code);
    const batch = {
      digest,
      manifest: parseOriginGuideManifest({ version: 1, plans: [fixture] }),
    };
    const src = await registerSource({
      institutionId,
      url: guideUrlFor(fixture),
      kind: "html",
      connector: UAM_CONNECTOR_ID,
      minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
      legalNoticeUrl: UAM_LEGAL_NOTICE_URL,
    });
    const requests: string[] = [];
    const files = localFileStore(filesRoot);
    const deps: ConnectorFetchOptions = {
      files,
      robotsCache: new RobotsCache(),
      rateLimiter: new HostRateLimiter({ sleep: async () => {} }),
      lookupAddresses: async () => ["1.1.1.1"],
      fetchFn: async (target, init) => {
        const path = new URL(String(target)).pathname;
        requests.push(`${init?.method ?? "GET"} ${path}`);
        if (path === "/robots.txt")
          return new Response("User-agent: *\nAllow: /\n");
        return new Response(fakeGuide(code), {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
    };
    const legacy = await fetchSource({ ...deps, sourceId: src.id });
    const [originalAttempt] = await listFetchAttemptsForSource(src.id);
    if (!legacy.captureId || !originalAttempt)
      throw new Error("Missing raw fixture");
    expect(legacy.normalizerVersion).toBe(RAW_BYTES_NORMALIZER_VERSION);
    expect(
      await executeOriginGuideBatch(
        batch,
        {
          ...options,
          command: "enqueue",
          recoverAttemptId: originalAttempt.id,
        },
        deps,
      ),
    ).toMatchObject({ counts: { enqueuedFetch: 1 } });
    const {
      rows: [job],
    } = await sql().query<{ id: string; priority: number }>(
      "SELECT id, priority FROM jobs.job WHERE name = $1 AND data->>'sourceId' = $2",
      [sourceFetchJob.name, src.id],
    );
    if (!job) throw new Error("Missing directed recovery job");
    const handlers = createHandlers({
      sourceFetch: deps,
      sourceExtract: { files },
      sourceExtractPriority: job.priority,
    }).filter(
      ({ job }) =>
        job.name === sourceFetchJob.name || job.name === sourceExtractJob.name,
    );

    const beforeRecovery = requests.length;
    let attemptsAtEnqueue: Awaited<
      ReturnType<typeof listFetchAttemptsForSource>
    > = [];
    {
      using send = vi
        .spyOn(await getBoss(), "send")
        .mockImplementationOnce(async () => {
          // This read is outside the recovery transaction.
          attemptsAtEnqueue = await listFetchAttemptsForSource(src.id);
          throw new Error("Synthetic extraction enqueue failure");
        });
      expect(
        await drain(handlers, { maxJobs: 1, priority: job.priority }),
      ).toEqual({
        completed: 0,
        failed: 1,
      });
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        sourceExtractJob.name,
        {
          captureId: attemptsAtEnqueue[0]?.captureId,
          recoverySourceId: src.id,
          recoveryAttemptId: job.id,
        },
        expect.objectContaining({ priority: job.priority }),
      );
    }
    expect(await getJobInfo(sourceFetchJob, job.id)).toMatchObject({
      status: "retrying",
    });
    const attempts = await listFetchAttemptsForSource(src.id);
    const [recoveredAttempt] = attempts;
    const recoveredId = recoveredAttempt?.captureId;
    if (!recoveredId) throw new Error("Missing recovered capture");
    expect(attemptsAtEnqueue).toEqual(attempts);
    expect(attempts).toEqual([
      expect.objectContaining({ id: job.id, outcome: "downloaded" }),
      originalAttempt,
    ]);
    expect(recoveredId).not.toBe(legacy.captureId);
    const captures = await listCapturesForSource(src.id);
    expect(captures).toMatchObject([
      { id: recoveredId, normalizerVersion: UAM_NORMALIZER_VERSION },
      { id: legacy.captureId, normalizerVersion: RAW_BYTES_NORMALIZER_VERSION },
    ]);
    expect(await listExtractionsForCapture(recoveredId)).toEqual([]);
    expect(requests.slice(beforeRecovery)).toEqual([
      expect.stringMatching(/^POST /),
    ]);
    let replacementId: string | null = null;
    if (change === "review") {
      await recordCaptureReview({
        captureId: recoveredId,
        decision: "in_review",
      });
    } else if (change === "newer capture") {
      const later = await fetchSource({
        ...deps,
        sourceId: src.id,
        fetchFn: async () =>
          new Response(fakeGuide(code).replace("Tema de prueba", "Otro tema"), {
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      });
      expect(later.storedNewCapture).toBe(true);
      if (!later.captureId) throw new Error("Missing newer capture");
      replacementId = later.captureId;
    }
    const beforeRetry = await listFetchAttemptsForSource(src.id);
    const requestCount = requests.length;

    // The ordinary manifest may reconcile the committed download during
    // backoff. Its job must not win the singleton key with weaker checks.
    if (change.startsWith("reconcile")) {
      expect(
        await executeOriginGuideBatch(
          batch,
          {
            ...options,
            command: "enqueue",
          },
          deps,
        ),
      ).toMatchObject({
        counts: { enqueuedFetch: 0, enqueuedExtract: 1 },
      });
    }

    // Make this retry due without waiting for pg-boss's backoff.
    await sql().query(
      "UPDATE jobs.job SET start_after = now() WHERE name = $1 AND id = $2 AND state = 'retry'",
      [sourceFetchJob.name, job.id],
    );
    // Run just the fetch retry, leaving any queued extraction pending.
    expect(
      await drain(
        handlers.filter(({ job }) => job.name === sourceFetchJob.name),
        { maxJobs: 1, priority: job.priority },
      ),
    ).toEqual({ completed: 1, failed: 0 });
    expect(await getJobInfo(sourceFetchJob, job.id)).toMatchObject({
      status: "done",
      retryCount: 1,
    });

    expect(await listFetchAttemptsForSource(src.id)).toEqual(beforeRetry);
    expect(requests).toHaveLength(requestCount);
    expect(await listExtractionsForCapture(recoveredId)).toEqual([]);
    const queued = await sql().query<{ id: string; data: unknown }>(
      "SELECT id, data FROM jobs.job WHERE name = $1 AND data->>'captureId' = $2",
      [sourceExtractJob.name, recoveredId],
    );
    if (change === "review" || change === "newer capture") {
      expect(queued.rows).toEqual([]);
      if (replacementId)
        expect(await listExtractionsForCapture(replacementId)).toEqual([]);
      return;
    }
    expect(queued.rows).toEqual([
      {
        id: expect.any(String),
        data: {
          captureId: recoveredId,
          recoverySourceId: src.id,
          recoveryAttemptId: job.id,
        },
      },
    ]);
    const [extractionJob] = queued.rows;
    if (!extractionJob) throw new Error("Missing directed extraction job");
    expect(await enqueue(sourceExtractJob, { captureId: recoveredId })).toEqual(
      { enqueued: false, reason: "duplicate" },
    );

    if (
      change === "policy after dispatch" ||
      change === "reconcile before pause"
    ) {
      await updateSourceStatus(src.id, "paused");
    } else if (
      change === "rejection after dispatch" ||
      change === "reconcile before rejection"
    ) {
      await recordCaptureReview({
        captureId: recoveredId,
        decision: "rejected",
        expectedExtractionId: null,
      });
    }

    using readOriginal = vi.spyOn(files, "get");
    expect(
      await drain(handlers, { maxJobs: 1, priority: job.priority }),
    ).toEqual({ completed: 1, failed: 0 });
    expect(await getJobInfo(sourceExtractJob, extractionJob.id)).toMatchObject({
      status: "done",
      retryCount: 0,
    });
    expect(await listFetchAttemptsForSource(src.id)).toEqual(beforeRetry);
    expect(requests).toHaveLength(requestCount);
    const extractionsAfterRetry = await listExtractionsForCapture(recoveredId);
    if (change !== "none" && change !== "reconcile before retry") {
      expect(readOriginal).not.toHaveBeenCalled();
      expect(extractionsAfterRetry).toEqual([]);
      expect(await listExtractionsForCapture(legacy.captureId)).toEqual([]);
      return;
    }

    expect(await executeOriginGuideBatch(batch, options, deps)).toMatchObject({
      counts: {
        enqueuedFetch: 0,
        enqueuedExtract: 0,
      },
      drain: { failed: 0 },
    });
    expect(await listExtractionsForCapture(recoveredId)).toMatchObject([
      { extractedFields: { code } },
    ]);
    expect(await listExtractionsForCapture(legacy.captureId)).toEqual([]);
    expect(await listCapturesForSource(src.id)).toEqual(captures);
    expect(await listFetchAttemptsForSource(src.id)).toEqual(attempts);
    expect(requests).toHaveLength(requestCount);
    expect(
      extractionsAfterRetry,
      "The queue retry must recover extraction before batch reconciliation",
    ).toMatchObject([{ extractedFields: { code } }]);
  },
);

it("keeps a non-PDF response terminal until its exact attempt is selected", async () => {
  const urjcId = randomUUID();
  await sql().query(
    `INSERT INTO institutions.institution
     (id,code,name,country,website,source_url,source_quote)
     VALUES ($1,'ORIGIN-BATCH-URJC','Segunda institución de prueba','España','https://www.urjc.es','https://example.test','Ficha ficticia')`,
    [urjcId],
  );
  try {
    const code = "909006";
    const planCode = "786";
    const guideUrl = buildUrjcGuideUrl({
      academicYear: year,
      planCode,
      subjectCode: code,
    });
    const listingUrl =
      "https://servicios.urjc.es/guiasdocentes/mostrarGuias.jsp";
    const batch = {
      digest,
      manifest: parseOriginGuideManifest({
        version: 1,
        plans: [
          {
            ...plan(planCode, code),
            connectorId: URJC_CONNECTOR_ID,
            centerCode: null,
            listingUrl,
            evidence: { url: listingUrl, quote: "Relación ficticia" },
            guides: [
              {
                code,
                guideUrl,
                title: "Materia ficticia",
                status: "Finalizada",
              },
            ],
          },
        ],
      }),
    };
    const pdf = buildSyntheticPdf({
      pages: [
        [
          "I.-Identificación de la asignatura",
          `Código: ${code}`,
          "Nombre de la asignatura: Materia ficticia",
          "Nº de créditos: 6",
          "IV.-Contenido",
          "Tema 1. Pruebas sintéticas y sus fundamentos.",
        ],
      ],
    });
    let posts = 0;
    const deps: ConnectorFetchOptions = {
      files: localFileStore(filesRoot),
      robotsCache: new RobotsCache(),
      rateLimiter: new HostRateLimiter({ sleep: async () => {} }),
      lookupAddresses: async () => ["1.1.1.1"],
      fetchFn: async (target, init) => {
        if (new URL(String(target)).pathname === "/robots.txt")
          return new Response("User-agent: *\nAllow: /\n");
        if (init?.method === "GET")
          return new Response(null, {
            headers: { "set-cookie": "JSESSIONID=TEST" },
          });
        expect(init?.method).toBe("POST");
        return new Response(++posts === 1 ? "   \n" : Buffer.from(pdf), {
          headers: { "content-type": "application/pdf" },
        });
      },
    };
    const run = { ...options, maxJobs: 2 };
    expect(await executeOriginGuideBatch(batch, run, deps)).toMatchObject({
      drain: { completed: 1, failed: 0 },
    });
    const {
      rows: [src],
    } = await sql().query<{ id: string }>(
      "select id from sources.source where url=$1",
      [guideUrl],
    );
    if (!src) throw new Error("Missing test source");
    const [invalid] = await listFetchAttemptsForSource(src.id);
    if (!invalid) throw new Error("Missing invalid attempt");
    expect(invalid).toMatchObject({
      errorCode: "INVALID_GUIDE_PDF",
      outcome: "failed",
      captureId: null,
    });
    expect(await listCapturesForSource(src.id)).toEqual([]);
    expect(
      await executeOriginGuideBatch(batch, { ...run, retryFailed: true }, deps),
    ).toMatchObject({ drain: { completed: 0, failed: 0 } });
    expect(posts).toBe(1);
    const directed = {
      ...run,
      command: "enqueue",
      recoverAttemptId: invalid.id,
    } as const;
    expect(await executeOriginGuideBatch(batch, directed, deps)).toMatchObject({
      counts: { enqueuedFetch: 1 },
    });
    expect(await executeOriginGuideBatch(batch, run, deps)).toMatchObject({
      drain: { completed: 2, failed: 0 },
    });
    expect(posts).toBe(2);
    const [current] = await listCapturesForSource(src.id);
    if (!current) throw new Error("Missing current capture");
    expect(current.normalizerVersion).toBe(URJC_NORMALIZER_VERSION);
    expect(await listExtractionsForCapture(current.id)).toMatchObject([
      { extractedFields: { code } },
    ]);
    await expect(
      executeOriginGuideBatch(batch, directed, deps),
    ).rejects.toThrow("no longer eligible");
  } finally {
    await sql().query("DELETE FROM institutions.institution WHERE id=$1", [
      urjcId,
    ]);
  }
});

it("shares request start cadence across independent limiter instances using PostgreSQL", async () => {
  const host = "origin-fixture.example.test";
  const intervals = new Map([[host, 30]]);
  const timestamps: number[] = [];
  const capture = async () => {
    timestamps.push(performance.now());
    await sleep(20);
  };
  await Promise.all([
    new PostgresHostRateLimiter(intervals).request(host, 15, capture),
    new PostgresHostRateLimiter(intervals).request(host, 15, capture),
  ]);
  expect(timestamps).toHaveLength(2);
  expect((timestamps[1] ?? 0) - (timestamps[0] ?? 0)).toBeGreaterThanOrEqual(
    45,
  );
});

it("cancels a request in flight when the budget expires and retries the same page", async () => {
  const pending = {
    digest,
    manifest: parseOriginGuideManifest({ version: 1, plans: [outsidePlan] }),
  };
  let interrupted = false;
  const deps: ConnectorFetchOptions = {
    files: localFileStore(filesRoot),
    rateLimiter: new HostRateLimiter({ sleep: async () => {} }),
    robotsCache: new RobotsCache(),
    lookupAddresses: async () => ["1.1.1.1"],
    fetchFn: async (target, init) => {
      if (new URL(String(target)).pathname === "/robots.txt")
        return new Response("User-agent: *\nAllow: /\n");
      if (interrupted)
        return new Response(fakeGuide("909003"), {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      try {
        await sleep(10_000, undefined, { signal: init?.signal ?? undefined });
        throw new Error("Request outlived its budget");
      } finally {
        interrupted = init?.signal?.aborted === true;
      }
    },
  };
  expect(
    await executeOriginGuideBatch(
      pending,
      { ...options, budgetSeconds: 2 },
      deps,
    ),
  ).toMatchObject({ budgetExhausted: true });
  expect(interrupted).toBe(true);
  expect(
    await executeOriginGuideBatch(
      pending,
      { ...options, maxJobs: 2, retryFailed: true },
      deps,
    ),
  ).toMatchObject({
    counts: { enqueuedFetch: 1 },
    drain: { completed: 2, failed: 0 },
    budgetExhausted: false,
  });
});
