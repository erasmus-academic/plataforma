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
  CaptureNotReviewableError,
  type ContentNormalizer,
  DEFAULT_USER_AGENT,
  fetchSource,
  getLatestCaptureReview,
  getSourceById,
  HostRateLimiter,
  InvalidSourceUrlError,
  listCapturesForSource,
  listFetchAttemptsForSource,
  RobotsCache,
  recordCaptureReview,
  registerSource,
  updateSourceStatus,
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
      allowPrivateAddresses: true,
    });

    const { limiter, now, sleep } = fastLimiter();
    const result = await fetchSource({
      sourceId: src.id,
      files: localFileStore(filesDir),
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      allowPrivateAddresses: true,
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

  it("fails closed on robots.txt 403, 429 and 500 without caching transient errors for 24 h", async () => {
    routes.clear();
    seenRequests.length = 0;

    let robotsStatus = 403;
    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(robotsStatus, { "content-type": "text/plain" });
      res.end(
        robotsStatus === 200
          ? "User-agent: *\nAllow: /\n"
          : `status ${robotsStatus}`,
      );
    });
    routes.set("/fail-closed/guide.html", (_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html>ok</html>");
    });

    const src = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/fail-closed/guide.html`,
      kind: "html",
      connector: "test-robots-fail-closed",
      allowPrivateAddresses: true,
    });
    const store = localFileStore(filesDir);
    const { limiter, now, sleep } = fastLimiter();

    // 403 -> disallowed, guide never fetched.
    const res403 = await fetchSource({
      sourceId: src.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      allowPrivateAddresses: true,
      now,
      sleep,
    });
    expect(res403.outcome).toBe("robots_disallowed");
    expect(seenRequests.map((r) => r.path)).toEqual(["/robots.txt"]);

    // 429 and 500 -> fail closed (ROBOTS_UNAVAILABLE) and NOT cached 24 h.
    const sharedCache = new RobotsCache({ now });
    for (const status of [429, 500]) {
      robotsStatus = status;
      seenRequests.length = 0;
      const resErr = await fetchSource({
        sourceId: src.id,
        files: store,
        robotsCache: sharedCache,
        rateLimiter: limiter,
        allowPrivateAddresses: true,
        now,
        sleep,
      });
      expect(resErr.outcome).toBe("failed");
      expect(seenRequests.map((r) => r.path)).toEqual(["/robots.txt"]);
      expect((await getSourceById(src.id))?.robotsStatus).toBe("error");
    }

    // Once /robots.txt recovers, the same cache retries immediately and succeeds.
    robotsStatus = 200;
    seenRequests.length = 0;
    const recovered = await fetchSource({
      sourceId: src.id,
      files: store,
      robotsCache: sharedCache,
      rateLimiter: limiter,
      allowPrivateAddresses: true,
      now,
      sleep,
    });
    expect(recovered.outcome).toBe("downloaded");
    expect(seenRequests.map((r) => r.path)).toEqual([
      "/robots.txt",
      "/fail-closed/guide.html",
    ]);
  });

  it("follows redirects manually, re-checks robots.txt on every hop and blocks SSRF targets", async () => {
    routes.clear();
    seenRequests.length = 0;
    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("User-agent: *\nDisallow: /forbidden/\nAllow: /\n");
    });
    routes.set("/redir/to-forbidden", (_req, res) => {
      res.writeHead(302, { location: "/forbidden/secret.html" });
      res.end();
    });
    routes.set("/forbidden/secret.html", (_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html>must never be downloaded</html>");
    });
    routes.set("/redir/loop", (_req, res) => {
      res.writeHead(302, { location: "/redir/loop" });
      res.end();
    });

    const store = localFileStore(filesDir);
    const { limiter, now, sleep } = fastLimiter();

    // 1. Default registration rejects loopback / metadata / credential URLs.
    await expect(
      registerSource({
        institutionId: randomUUID(),
        url: `${serverUrl}/redir/to-forbidden`,
        kind: "html",
        connector: "test-ssrf-default",
      }),
    ).rejects.toThrow(InvalidSourceUrlError);

    // 2. Redirect to a robots-disallowed path stops before fetching the target.
    const toForbidden = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/redir/to-forbidden`,
      kind: "html",
      connector: "test-redir-robots",
      allowPrivateAddresses: true,
    });
    const forbiddenResult = await fetchSource({
      sourceId: toForbidden.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      allowPrivateAddresses: true,
      now,
      sleep,
    });
    expect(forbiddenResult.outcome).toBe("robots_disallowed");
    expect(seenRequests.map((r) => r.path)).toEqual([
      "/robots.txt",
      "/redir/to-forbidden",
    ]);

    // 3. Redirect loop fails with TOO_MANY_REDIRECTS.
    const loopSrc = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/redir/loop`,
      kind: "html",
      connector: "test-redir-loop",
      allowPrivateAddresses: true,
    });
    const loopResult = await fetchSource({
      sourceId: loopSrc.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      allowPrivateAddresses: true,
      maxRedirects: 2,
      now,
      sleep,
    });
    expect(loopResult.outcome).toBe("failed");
    const loopAttempts = await listFetchAttemptsForSource(loopSrc.id);
    expect(loopAttempts[0]?.errorCode).toBe("TOO_MANY_REDIRECTS");

    // 4. Redirect from a public URL to cloud metadata IP is blocked (SSRF).
    const publicSrc = await registerSource({
      institutionId: randomUUID(),
      url: `https://public-${randomUUID()}.example.test/start`,
      kind: "html",
      connector: "test-ssrf-redirect",
    });
    const requestedUrls: string[] = [];
    const ssrfResult = await fetchSource({
      sourceId: publicSrc.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      lookupAddresses: async () => ["93.184.216.34"],
      fetchFn: async (url) => {
        const href = String(url);
        requestedUrls.push(href);
        if (href.endsWith("/robots.txt")) {
          return new Response("User-agent: *\nAllow: /\n", {
            status: 200,
            headers: { "content-type": "text/plain" },
          });
        }
        return new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        });
      },
      now,
      sleep,
    });
    expect(ssrfResult.outcome).toBe("failed");
    expect(requestedUrls.some((u) => u.includes("169.254.169.254"))).toBe(
      false,
    );
    const ssrfAttempts = await listFetchAttemptsForSource(publicSrc.id);
    expect(ssrfAttempts[0]?.errorCode).toBe("UNSAFE_REDIRECT");
  });

  it("refuses to fetch paused, blocked or retired sources without issuing HTTP requests", async () => {
    routes.clear();
    seenRequests.length = 0;

    const src = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/inactive/guide.html`,
      kind: "html",
      connector: "test-inactive",
      allowPrivateAddresses: true,
    });
    const store = localFileStore(filesDir);
    const { limiter, now, sleep } = fastLimiter();

    for (const status of ["paused", "blocked", "retired"] as const) {
      await updateSourceStatus(src.id, status);
      const res = await fetchSource({
        sourceId: src.id,
        files: store,
        robotsCache: new RobotsCache({ now }),
        rateLimiter: limiter,
        allowPrivateAddresses: true,
        now,
        sleep,
      });
      expect(res.outcome).toBe("failed");
      expect(res.attempts).toBe(0);
    }

    expect(seenRequests).toHaveLength(0);
    const attempts = await listFetchAttemptsForSource(src.id);
    expect(attempts.map((a) => a.errorCode).sort()).toEqual([
      "SOURCE_BLOCKED",
      "SOURCE_PAUSED",
      "SOURCE_RETIRED",
    ]);
  });

  it("never downloads or stores files for TDM-reserved sources, checking headers before reading the body", async () => {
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
      // Larger than the test maxBytes cap below: checking the header before
      // reading the body guarantees we cancel the stream and return reserved.
      res.end("x".repeat(4_096));
    });

    // Case 1: already declared reserved -> zero HTTP requests.
    const declared = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/declared-reserved/guide.html`,
      kind: "html",
      connector: "test-reserved",
      tdmReservation: "reserved",
      allowPrivateAddresses: true,
    });
    const store = localFileStore(filesDir);
    const { limiter, now, sleep } = fastLimiter();

    const declaredResult = await fetchSource({
      sourceId: declared.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      allowPrivateAddresses: true,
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
      fileSha256: null,
      fileSizeBytes: null,
    });

    // Reserved captures cannot be reviewed or published.
    await expect(
      recordCaptureReview({
        captureId: declaredCaptures[0]?.id as string,
        decision: "published",
      }),
    ).rejects.toThrow(CaptureNotReviewableError);

    // Case 2: server sends `tdm-reservation: 1` -> stream cancelled before reading body.
    const fromHeader = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/header-reserved/guide.html`,
      kind: "html",
      connector: "test-reserved-header",
      allowPrivateAddresses: true,
    });
    const headerResult = await fetchSource({
      sourceId: fromHeader.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      allowPrivateAddresses: true,
      maxBytes: 128,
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
      fileSha256: null,
      fileSizeBytes: null,
    });
  });

  it("enforces streaming byte caps and request timeouts", async () => {
    routes.clear();
    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("User-agent: *\nAllow: /\n");
    });
    routes.set("/too-big/guide.bin", (_req, res) => {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.end(Buffer.alloc(2_048, 0x41));
    });
    routes.set("/slow/guide.html", (_req, res) => {
      const timer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { "content-type": "text/html" });
          res.end("<html>late</html>");
        }
      }, 500);
      res.on("close", () => clearTimeout(timer));
    });

    const store = localFileStore(filesDir);
    const { limiter, now, sleep } = fastLimiter();

    const bigSrc = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/too-big/guide.bin`,
      kind: "pdf",
      connector: "test-size-limit",
      allowPrivateAddresses: true,
    });
    const bigRes = await fetchSource({
      sourceId: bigSrc.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      allowPrivateAddresses: true,
      maxBytes: 512,
      now,
      sleep,
    });
    expect(bigRes.outcome).toBe("failed");
    expect(await listCapturesForSource(bigSrc.id)).toHaveLength(0);
    expect((await listFetchAttemptsForSource(bigSrc.id))[0]?.errorCode).toBe(
      "RESPONSE_TOO_LARGE",
    );

    const slowSrc = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/slow/guide.html`,
      kind: "html",
      connector: "test-timeout",
      allowPrivateAddresses: true,
    });
    const slowRes = await fetchSource({
      sourceId: slowSrc.id,
      files: store,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: limiter,
      allowPrivateAddresses: true,
      requestTimeoutMs: 50,
      maxAttempts: 1,
      now,
      sleep,
    });
    expect(slowRes.outcome).toBe("failed");
    expect((await listFetchAttemptsForSource(slowSrc.id))[0]?.errorCode).toBe(
      "NETWORK_ERROR",
    );
  });

  it("handles ETag/Last-Modified 304, 5xx retries with backoff, content updates and append-only capture reviews", async () => {
    routes.clear();
    let version = 1;
    let transientFailures = 0;
    const lastModifiedValue = "Tue, 01 Dec 2026 10:00:00 GMT";
    let sawIfModifiedSince: string | undefined;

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
      if (req.headers["if-modified-since"]) {
        sawIfModifiedSince = String(req.headers["if-modified-since"]);
      }
      if (
        req.headers["if-none-match"] === etag &&
        req.headers["if-modified-since"] === lastModifiedValue
      ) {
        res.writeHead(304);
        res.end();
        return;
      }
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        etag,
        "last-modified": lastModifiedValue,
      });
      res.end(`<html><body>Syllabus version ${version}</body></html>`);
    });

    const src = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/course/cs101`,
      kind: "html",
      connector: "test-conditional",
      allowPrivateAddresses: true,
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
      allowPrivateAddresses: true,
      now,
      sleep,
    });
    expect(first.outcome).toBe("downloaded");
    expect(first.storedNewCapture).toBe(true);
    expect(first.fileKey).toMatch(/^captures\/[0-9a-f]{64}$/);
    expect(await store.exists(first.fileKey as string)).toBe(true);
    expect((await getSourceById(src.id))?.robotsStatus).toBe("missing");

    // 2. Conditional request sends both ETag and If-Modified-Since -> 304, no new capture.
    const second = await fetchSource({
      sourceId: src.id,
      files: store,
      robotsCache: cache,
      rateLimiter: limiter,
      allowPrivateAddresses: true,
      now,
      sleep,
    });
    expect(second.outcome).toBe("not_modified");
    expect(sawIfModifiedSince).toBe(lastModifiedValue);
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
      allowPrivateAddresses: true,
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

    // 4. Review decisions are append-only on capture_review without mutating capture.
    const review = await recordCaptureReview({
      captureId: third.captureId as string,
      decision: "published",
      notes: "Verified guide",
    });
    expect(review.decision).toBe("published");
    expect(
      (await getLatestCaptureReview(third.captureId as string))?.decision,
    ).toBe("published");
    const { rows: statusRows } = await sql().query(
      "SELECT status FROM sources.capture WHERE id = $1",
      [third.captureId],
    );
    expect(statusRows[0]?.status).toBe("downloaded");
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
      allowPrivateAddresses: true,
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
      allowPrivateAddresses: true,
      now,
      sleep,
    });
    const second = await fetchSource({
      sourceId: src.id,
      normalizer: fakeNormalizer,
      files: store,
      robotsCache: cache,
      rateLimiter: limiter,
      allowPrivateAddresses: true,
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
    expect(second.fileKey).toBeNull();
    expect(second.retainedOriginal).toEqual({
      fileKey: first.fileKey,
      fileSha256: first.fileSha256,
      normalizerVersion: first.normalizerVersion,
    });
    expect(await store.exists(`captures/${second.fileSha256}`)).toBe(false);
    expect(await listCapturesForSource(src.id)).toHaveLength(1);
  });

  it("enforces database CHECK constraints and ON DELETE RESTRICT provenance protection", async () => {
    const src = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/constraints/guide`,
      kind: "html",
      connector: "test-constraints",
      allowPrivateAddresses: true,
    });

    // Non-content captures (reserved, unavailable) cannot store file_key, file_sha256 or file_size_bytes.
    await expect(
      sql().query(
        `INSERT INTO sources.capture (source_id, source_url, status, file_key)
         VALUES ($1, $2, 'reserved', 'captures/${"a".repeat(64)}')`,
        [src.id, src.url],
      ),
    ).rejects.toThrow();

    await expect(
      sql().query(
        `INSERT INTO sources.capture (source_id, source_url, status, file_sha256, file_size_bytes)
         VALUES ($1, $2, 'unavailable', '${"a".repeat(64)}', 100)`,
        [src.id, src.url],
      ),
    ).rejects.toThrow();

    // Captures cannot point outside the captures/ space.
    await expect(
      sql().query(
        `INSERT INTO sources.capture (source_id, source_url, status, file_key)
         VALUES ($1, $2, 'downloaded', 'exports/${"a".repeat(64)}')`,
        [src.id, src.url],
      ),
    ).rejects.toThrow();

    // ON DELETE RESTRICT prevents cascading deletion of provenance history.
    await sql().query(
      `INSERT INTO sources.capture (source_id, source_url, status)
       VALUES ($1, $2, 'reserved')`,
      [src.id, src.url],
    );
    await expect(
      sql().query("DELETE FROM sources.source WHERE id = $1", [src.id]),
    ).rejects.toThrow();
  });
});
