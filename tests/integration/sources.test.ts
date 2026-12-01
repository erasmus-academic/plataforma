import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeDb } from "@ea/db";
import { localFileStore } from "@ea/files";
import {
  type ContentNormalizer,
  DEFAULT_USER_AGENT,
  fetchSource,
  getSourceById,
  HostRateLimiter,
  listCapturesForSource,
  listFetchAttemptsForSource,
  RobotsCache,
  recordCaptureReview,
  registerSource,
} from "@ea/sources";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

type RouteHandler = (req: IncomingMessage, res: ServerResponse) => void;

let serverUrl = "";
let serverClose: () => Promise<void>;
let filesDir = "";
const routes = new Map<string, RouteHandler>();
const seenRequests: { path: string; userAgent: string | undefined }[] = [];

beforeAll(async () => {
  filesDir = await mkdtemp(join(tmpdir(), "ea-sources-it-"));
  const server = createServer((req, res) => {
    const path = req.url ?? "/";
    seenRequests.push({ path, userAgent: req.headers["user-agent"] });
    const handler = routes.get(path);
    if (handler) {
      handler(req, res);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not Found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  serverUrl = `http://127.0.0.1:${address.port}`;
  serverClose = () =>
    new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
});

afterAll(async () => {
  await serverClose();
  await rm(filesDir, { recursive: true, force: true });
  await closeDb();
  await closeSql();
});

function fastLimiter() {
  let clock = 1_000_000;
  const waited: number[] = [];
  const limiter = new HostRateLimiter({
    now: () => clock,
    sleep: async (ms) => {
      waited.push(ms);
      clock += ms;
    },
  });
  return {
    limiter,
    waited,
    now: () => clock,
    sleep: async (ms: number) => {
      waited.push(ms);
      clock += ms;
    },
  };
}

describe("respectful source fetcher against a local simulated server (I1-05)", () => {
  it("refuses to download when robots.txt disallows the path and identifies itself as the bot", async () => {
    routes.clear();
    seenRequests.length = 0;
    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("User-agent: *\nDisallow: /blocked/\n");
    });
    routes.set("/blocked/guide.html", (_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html>should never be downloaded</html>");
    });

    const src = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/blocked/guide.html`,
      kind: "html",
      connector: "test-robots",
    });

    const { limiter, now, sleep } = fastLimiter();
    const result = await fetchSource({
      sourceId: src.id,
      files: localFileStore(filesDir),
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      now,
      sleep,
    });

    expect(result.outcome).toBe("robots_disallowed");
    expect(result.storedNewCapture).toBe(false);
    expect(result.fileKey).toBeNull();

    // Only /robots.txt was requested, with the project bot User-Agent.
    expect(seenRequests.map((r) => r.path)).toEqual(["/robots.txt"]);
    expect(seenRequests[0]?.userAgent).toBe(DEFAULT_USER_AGENT);

    const updated = await getSourceById(src.id);
    expect(updated?.robotsStatus).toBe("disallowed");
    expect(updated?.robotsCheckedAt).not.toBeNull();
    expect(await listCapturesForSource(src.id)).toHaveLength(0);
  });

  it("never downloads or stores files for TDM-reserved sources (declared or via response header)", async () => {
    routes.clear();
    seenRequests.length = 0;
    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("User-agent: *\nAllow: /\n");
    });
    routes.set("/header-reserved/guide.html", (_req, res) => {
      res.writeHead(200, {
        "content-type": "text/html",
        "tdm-reservation": "1",
      });
      res.end("<html>reserved content</html>");
    });

    // Case 1: already declared reserved -> zero HTTP requests.
    const declared = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/declared-reserved/guide.html`,
      kind: "html",
      connector: "test-reserved",
      tdmReservation: "reserved",
    });
    const store = localFileStore(filesDir);
    const { limiter, now, sleep } = fastLimiter();

    const declaredResult = await fetchSource({
      sourceId: declared.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      now,
      sleep,
    });
    expect(declaredResult.outcome).toBe("reserved");
    expect(declaredResult.fileKey).toBeNull();
    expect(seenRequests).toHaveLength(0);

    const declaredCaptures = await listCapturesForSource(declared.id);
    expect(declaredCaptures).toHaveLength(1);
    expect(declaredCaptures[0]).toMatchObject({
      status: "reserved",
      fileKey: null,
    });

    // Case 2: server sends `tdm-reservation: 1` -> bytes discarded, marked reserved.
    const fromHeader = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/header-reserved/guide.html`,
      kind: "html",
      connector: "test-reserved-header",
    });
    const headerResult = await fetchSource({
      sourceId: fromHeader.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      now,
      sleep,
    });
    expect(headerResult.outcome).toBe("reserved");
    expect(headerResult.fileKey).toBeNull();
    expect((await getSourceById(fromHeader.id))?.tdmReservation).toBe(
      "reserved",
    );
    const headerCaptures = await listCapturesForSource(fromHeader.id);
    expect(headerCaptures).toHaveLength(1);
    expect(headerCaptures[0]).toMatchObject({
      status: "reserved",
      fileKey: null,
    });
  });

  it("handles ETag/Last-Modified 304, 5xx retries with backoff and content updates under captures/", async () => {
    routes.clear();
    let version = 1;
    let transientFailures = 0;

    // Soft-404 HTML on /robots.txt must be treated as missing (allowed).
    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<!DOCTYPE html><html><body>Not found</body></html>");
    });

    routes.set("/course/cs101", (req, res) => {
      if (transientFailures > 0) {
        transientFailures--;
        res.writeHead(503, { "content-type": "text/plain" });
        res.end("temporarily unavailable");
        return;
      }
      const etag = `"v${version}"`;
      if (req.headers["if-none-match"] === etag) {
        res.writeHead(304);
        res.end();
        return;
      }
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        etag,
        "last-modified": "Tue, 01 Dec 2026 10:00:00 GMT",
      });
      res.end(`<html><body>Syllabus version ${version}</body></html>`);
    });

    const src = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/course/cs101`,
      kind: "html",
      connector: "test-conditional",
    });
    const store = localFileStore(filesDir);
    const { limiter, waited, now, sleep } = fastLimiter();
    const cache = new RobotsCache({ now });

    // 1. Initial download stores file under captures/<sha256>.
    const first = await fetchSource({
      sourceId: src.id,
      files: store,
      robotsCache: cache,
      rateLimiter: limiter,
      now,
      sleep,
    });
    expect(first.outcome).toBe("downloaded");
    expect(first.storedNewCapture).toBe(true);
    expect(first.fileKey).toMatch(/^captures\/[0-9a-f]{64}$/);
    expect(await store.exists(first.fileKey as string)).toBe(true);
    expect((await getSourceById(src.id))?.robotsStatus).toBe("missing");

    // 2. Conditional request returns 304 Not Modified -> no new capture.
    const second = await fetchSource({
      sourceId: src.id,
      files: store,
      robotsCache: cache,
      rateLimiter: limiter,
      now,
      sleep,
    });
    expect(second.outcome).toBe("not_modified");
    expect(second.storedNewCapture).toBe(false);
    expect(second.captureId).toBe(first.captureId);
    expect(await listCapturesForSource(src.id)).toHaveLength(1);

    // 3. Content changes + two 503 responses -> retries with exponential backoff and succeeds.
    version = 2;
    transientFailures = 2;
    waited.length = 0;
    const third = await fetchSource({
      sourceId: src.id,
      files: store,
      robotsCache: cache,
      rateLimiter: limiter,
      baseBackoffMs: 1_000,
      maxAttempts: 3,
      now,
      sleep,
    });
    expect(third.outcome).toBe("downloaded");
    expect(third.attempts).toBe(3);
    expect(third.storedNewCapture).toBe(true);
    expect(third.captureId).not.toBe(first.captureId);
    expect(third.fileKey).not.toBe(first.fileKey);
    expect(third.fileKey).toMatch(/^captures\/[0-9a-f]{64}$/);
    // Rate-limit waits + exponential backoffs recorded cleanly without real waiting.
    expect(waited.some((ms) => ms >= 1_000)).toBe(true);

    const captures = await listCapturesForSource(src.id);
    expect(captures).toHaveLength(2);

    const attempts = await listFetchAttemptsForSource(src.id);
    expect(
      attempts.filter((a) => a.outcome === "retryable_error"),
    ).toHaveLength(2);
    expect(attempts.filter((a) => a.outcome === "not_modified")).toHaveLength(
      1,
    );

    // Review transitions advance capture status and audit cleanly.
    const review = await recordCaptureReview({
      captureId: third.captureId as string,
      decision: "approved",
      notes: "Verified guide",
    });
    expect(review.decision).toBe("approved");
    const { rows: statusRows } = await sql().query(
      "SELECT status FROM sources.capture WHERE id = $1",
      [third.captureId],
    );
    expect(statusRows[0]?.status).toBe("published");
  });

  it("creates a single capture when a fake normalizer strips per-download noise (AR-13)", async () => {
    routes.clear();
    let downloadCounter = 0;

    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("User-agent: *\nAllow: /\n");
    });
    routes.set("/signed/guide.txt", (_req, res) => {
      downloadCounter++;
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(
        `Asignatura: Sistemas Distribuidos\nCréditos: 6\nFecha firma: 2026-12-01 12:00:0${downloadCounter} | Hash: abc${downloadCounter}\n`,
      );
    });

    const fakeNormalizer: ContentNormalizer = {
      version: "fake-strip-signature@1",
      normalize: ({ bytes }) =>
        new TextDecoder()
          .decode(bytes)
          .replace(/^Fecha firma:.*$/gm, "")
          .trim(),
    };

    const src = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/signed/guide.txt`,
      kind: "pdf",
      connector: "test-normalizer",
    });
    const store = localFileStore(filesDir);
    const { limiter, now, sleep } = fastLimiter();
    const cache = new RobotsCache({ now });

    const first = await fetchSource({
      sourceId: src.id,
      normalizer: fakeNormalizer,
      files: store,
      robotsCache: cache,
      rateLimiter: limiter,
      now,
      sleep,
    });
    const second = await fetchSource({
      sourceId: src.id,
      normalizer: fakeNormalizer,
      files: store,
      robotsCache: cache,
      rateLimiter: limiter,
      now,
      sleep,
    });

    expect(first.outcome).toBe("downloaded");
    expect(first.storedNewCapture).toBe(true);
    expect(first.normalizerVersion).toBe("fake-strip-signature@1");

    // Different file bytes, identical normalized text -> no second capture, no second file stored.
    expect(second.outcome).toBe("unchanged");
    expect(second.storedNewCapture).toBe(false);
    expect(second.captureId).toBe(first.captureId);
    expect(second.fileSha256).not.toBe(first.fileSha256);
    expect(second.normalizedTextSha256).toBe(first.normalizedTextSha256);
    expect(await store.exists(`captures/${second.fileSha256}`)).toBe(false);
    expect(await listCapturesForSource(src.id)).toHaveLength(1);
  });

  it("enforces database constraints on reserved captures and captures/ key prefix", async () => {
    const src = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/constraints/guide`,
      kind: "html",
      connector: "test-constraints",
    });

    await expect(
      sql().query(
        `INSERT INTO sources.capture (source_id, source_url, status, file_key)
         VALUES ($1, $2, 'reserved', 'captures/${"a".repeat(64)}')`,
        [src.id, src.url],
      ),
    ).rejects.toThrow();

    await expect(
      sql().query(
        `INSERT INTO sources.capture (source_id, source_url, status, file_key)
         VALUES ($1, $2, 'downloaded', 'exports/${"a".repeat(64)}')`,
        [src.id, src.url],
      ),
    ).rejects.toThrow();
  });
});
