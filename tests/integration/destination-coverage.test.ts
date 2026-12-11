import { randomUUID } from "node:crypto";
import { closeDb } from "@ea/db";
import { getFileStore } from "@ea/files";
import {
  extractCapture,
  fetchSource,
  HostRateLimiter,
  LODZ_CONNECTOR_ID,
  RobotsCache,
  recordCaptureReview,
  registerSource,
  reportDestinationCoverage,
  requireSourceConnector,
} from "@ea/sources";
import { afterAll, expect, it } from "vitest";

const connectorId = LODZ_CONNECTOR_ID;
const host = new URL(requireSourceConnector(connectorId).defaultBaseUrl).origin;
const url = () => `${host}/en/document/${randomUUID()}.html`;
const institutionId = randomUUID();
const input = { version: 1, connectorId, institutionId };

afterAll(closeDb);
it("keeps new, queued and closed captures distinct without exposing document data", async () => {
  const files = getFileStore();
  const guides = [
    { url: url(), code: "MATCH" },
    { url: url(), code: "MATCH" },
    { url: url() },
  ];
  const request = { ...input, guides };
  const register = (url: string, connector: string = connectorId) =>
    registerSource({ url, institutionId, connector, kind: "html" });
  const a = await register(guides[0].url);
  const b = await register(guides[1].url);
  await register(guides[2].url, "agh-sylabus-html");
  const capture = async (sourceId: string, code: string) => {
    let time = Date.now();
    const now = () => time;
    const sleep = async (ms: number) => {
      time += ms;
    };
    const result = await fetchSource({
      sourceId,
      files,
      now,
      sleep,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: new HostRateLimiter({ now, sleep }),
      lookupAddresses: async () => ["93.184.216.34"],
      fetchFn: async (request) =>
        String(request).endsWith("/robots.txt")
          ? new Response("User-agent: *\nAllow: /\n")
          : new Response(`<h1>SYNTHETIC</h1><p>Code: ${code}</p>`, {
              headers: { "content-type": "text/html" },
            }),
    });
    if (!result.captureId) throw new Error(result.outcome);
    return { captureId: result.captureId };
  };
  const extract = async (captureId: string) =>
    extractCapture({
      captureId,
      files,
      profile: {
        profileId: "destination-test",
        version: "1",
        format: "html",
        fields: {
          title: [{ selector: "h1" }],
          code: [{ labelPattern: /^Code$/ }],
        },
      },
    });
  const c = await capture(a.id, "MATCH");
  const first = await reportDestinationCoverage(request);
  expect(first).toMatchObject({
    expected: 3,
    queued: 1,
    extractedInQueue: 0,
    downloaded: 1,
  });
  expect(first.rows.map((r) => r.status)).toEqual([
    "downloaded",
    "no_capture",
    "not_in_scope",
  ]);
  await extract(c.captureId);
  await extract((await capture(b.id, "DIFFERENT")).captureId);
  const report = await reportDestinationCoverage(request);
  expect(report.rows.map((r) => r.identity)).toEqual([
    "match",
    "mismatch",
    null,
  ]);
  expect(report.extractedInQueue).toBe(2);
  expect(JSON.stringify(report)).not.toMatch(
    /SYNTHETIC|MATCH|DIFFERENT|https:/,
  );
  const wrong = await reportDestinationCoverage({
    ...request,
    institutionId: randomUUID(),
  });
  expect(wrong.rows.every((r) => r.status === "not_in_scope")).toBe(true);
  await recordCaptureReview({
    captureId: c.captureId,
    decision: "rejected",
    decidedBy: "synthetic-reviewer",
  });
  expect((await reportDestinationCoverage(request)).extractedInQueue).toBe(1);
  await capture(a.id, "NEXT");
  expect(await reportDestinationCoverage(request)).toMatchObject({
    downloaded: 2,
    queued: 2,
    extracted: 1,
    extractedInQueue: 1,
  });
});

it("rejects duplicate URLs, other origins and non-destination connectors", async () => {
  const guide = { url: url() };
  for (const guides of [
    [],
    [guide, guide],
    [{ url: "https://other.invalid/example" }],
    [{ url: `${guide.url}#x` }],
  ]) {
    await expect(
      reportDestinationCoverage({ ...input, guides }),
    ).rejects.toThrow();
  }
  await expect(
    reportDestinationCoverage({
      ...input,
      connectorId: "uam-sigma-html",
      guides: [guide],
    }),
  ).rejects.toThrow();
});
