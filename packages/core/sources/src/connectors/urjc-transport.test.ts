import type { Db } from "@ea/db";
import { fileKeyOf } from "@ea/files";
import { describe, expect, it, vi } from "vitest";
import { buildSyntheticPdf } from "../extraction/test-pdf.ts";
import { type FetchLike, fetchSource } from "../fetcher.ts";
import { RAW_BYTES_NORMALIZER_VERSION } from "../normalizer.ts";
import { HostRateLimiter } from "../rate-limiter.ts";
import {
  getLatestContentCapture,
  getSourceById,
  type SourceRecord,
} from "../repository.ts";
import { RobotsCache } from "../robots.ts";
import { capture, fetchAttempt } from "../schema.ts";
import {
  buildUrjcGuideUrl,
  fetchUrjcGuide,
  URJC_NORMALIZER_VERSION,
} from "./urjc.ts";

vi.mock("@ea/audit", () => ({ recordAuditEvent: vi.fn() }));
vi.mock("../repository.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../repository.ts")>()),
  getSourceById: vi.fn(),
  getLatestContentCapture: vi.fn().mockResolvedValue(null),
}));

const baseUrl = "https://guides.example.test/guides";
const canonicalUrl = buildUrjcGuideUrl({
  baseUrl,
  academicYear: "2026-27",
  planCode: "9900",
  subjectCode: "9900001",
});
const guidePdf = Buffer.from(
  buildSyntheticPdf({ pages: [["IV.-Contents", "Synthetic academic text."]] }),
);
const reservation = '<html><meta name="tdm-reservation" content="1"></html>';

function setup(url: string, respond: (url: string) => Response) {
  const src = {
    id: "synthetic-source",
    url,
    status: "active",
    tdmReservation: "unknown",
    minIntervalSeconds: 10,
  } as SourceRecord;
  vi.mocked(getSourceById).mockResolvedValue(src);
  vi.mocked(getLatestContentCapture).mockResolvedValue(null);

  const attempts = vi.fn();
  const captures = vi.fn();
  const sourceUpdates = vi.fn();
  const executor = {
    insert: vi.fn((table: unknown) => ({
      values:
        table === capture
          ? (values: unknown) => {
              captures(values);
              return { returning: async () => [{ id: "synthetic-capture" }] };
            }
          : table === fetchAttempt
            ? attempts
            : vi.fn(() => {
                throw new Error("unexpected insert");
              }),
    })),
    update: vi.fn(() => ({
      set: (values: unknown) => {
        sourceUpdates(values);
        return { where: async () => undefined };
      },
    })),
    execute: vi.fn(),
  };
  const db = {
    ...executor,
    transaction: (run: (tx: typeof executor) => unknown) => run(executor),
  } as unknown as Db;
  const put = vi.fn(async (bytes: Uint8Array) => fileKeyOf(bytes, "captures"));
  const fetchFn = vi.fn<FetchLike>(async (url) =>
    String(url).endsWith("/robots.txt")
      ? new Response(null, { status: 404 })
      : respond(String(url)),
  );
  let time = 0;
  const now = () => time;
  const sleep = async (ms: number) => {
    time += ms;
  };
  const options = {
    db,
    fetchFn,
    files: { put, get: vi.fn(), exists: vi.fn() },
    lookupAddresses: async () => ["93.184.216.34"],
    robotsCache: new RobotsCache({ now }),
    rateLimiter: new HostRateLimiter({ now, sleep }),
    now,
    sleep,
  };
  return { src, options, attempts, captures, sourceUpdates, put, fetchFn };
}

describe.each([
  { method: "GET", url: `${baseUrl}/legacy.pdf` },
  { method: "POST", url: canonicalUrl },
])("FU-01 $method guide transport", ({ method, url }) => {
  it.each([
    ["empty body", 200, ""],
    ["whitespace", 200, " \r\n\t "],
    ["HTML pretending to be PDF", 200, "<html>%PDF-1.4\n</html>"],
    ["PDF header alone", 200, "%PDF-1.4\n"],
    ["truncated PDF", 200, guidePdf.subarray(0, -6)],
    [
      "PDF with an invalid cross-reference offset",
      200,
      Buffer.from(
        guidePdf.toString("latin1").replace(/startxref\n\d+/, "startxref\n0"),
        "latin1",
      ),
    ],
    [
      "malformed PDF with trailer",
      200,
      "%PDF-1.4\nxref\nstartxref\n9\n%%EOF\n",
    ],
    [
      "PDF with no normalizable text",
      200,
      Buffer.from(buildSyntheticPdf({ pages: [[]] })),
    ],
    ["partial content with a complete PDF payload", 206, guidePdf],
  ] as const)(
    "rejects %s before persisting a capture",
    async (_label, status, body) => {
      const transport = setup(
        url,
        () =>
          new Response(body, {
            status,
            headers: { "content-type": "application/pdf" },
          }),
      );

      const result = await fetchUrjcGuide(transport.src, {
        ...transport.options,
        sessionCookie: "JSESSIONID=SYNTHETIC",
      });

      expect(transport.fetchFn.mock.calls.at(-1)?.[1]?.method).toBe(method);
      expect(result).toMatchObject({
        outcome: "failed",
        httpStatus: status,
        captureId: null,
        storedNewCapture: false,
        fileKey: null,
        normalizedTextSha256: null,
      });
      expect(transport.captures).not.toHaveBeenCalled();
      expect(transport.put).not.toHaveBeenCalled();
      expect(transport.attempts).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          outcome: "failed",
          httpStatus: status,
          errorCode: "INVALID_GUIDE_PDF",
          captureId: null,
        }),
      );
    },
  );

  it("accepts a complete PDF with a generic binary MIME", async () => {
    const transport = setup(
      url,
      () =>
        new Response(guidePdf, {
          headers: { "content-type": "application/octet-stream" },
        }),
    );
    const result = await fetchUrjcGuide(transport.src, {
      ...transport.options,
      sessionCookie: "JSESSIONID=SYNTHETIC",
    });
    expect(result).toMatchObject({
      outcome: "downloaded",
      storedNewCapture: true,
      normalizerVersion: URJC_NORMALIZER_VERSION,
    });
    expect(result.normalizedTextSha256).not.toBe(result.fileSha256);
    expect(transport.put).toHaveBeenCalledExactlyOnceWith(
      new Uint8Array(guidePdf),
      { space: "captures" },
    );
  });

  it("records a reservation in mislabeled partial content before PDF validation", async () => {
    const transport = setup(
      url,
      () =>
        new Response(reservation, {
          status: 206,
          headers: { "content-type": "application/pdf" },
        }),
    );
    const result = await fetchUrjcGuide(transport.src, {
      ...transport.options,
      sessionCookie: "JSESSIONID=SYNTHETIC",
    });
    expect(result).toMatchObject({
      outcome: "reserved",
      httpStatus: 206,
      fileKey: null,
    });
    expect(transport.sourceUpdates).toHaveBeenCalledWith({
      tdmReservation: "reserved",
    });
    expect(transport.attempts).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        outcome: "reserved",
        errorCode: "TDM_RESERVED",
      }),
    );
    expect(transport.put).not.toHaveBeenCalled();
  });
});

it.each([
  [
    "HTTP header",
    () => new Response(null, { headers: { "tdm-reservation": "1" } }),
  ],
  ["HTML meta without MIME", () => new Response(Buffer.from(reservation))],
  [
    "HTML meta after a PDF header with a misleading MIME",
    () =>
      new Response(`%PDF-1.4\n${reservation}`, {
        headers: { "content-type": "application/pdf" },
      }),
  ],
] as const)(
  "records the bootstrap reservation signaled by %s and skips POST",
  async (_label, response) => {
    const transport = setup(canonicalUrl, response);
    const result = await fetchUrjcGuide(transport.src, transport.options);

    expect(
      transport.fetchFn.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      ["https://guides.example.test/robots.txt", "GET"],
      [`${baseUrl}/`, "GET"],
    ]);
    expect(result).toMatchObject({
      outcome: "reserved",
      storedNewCapture: true,
      httpStatus: 200,
      fileKey: null,
    });
    expect(transport.sourceUpdates).toHaveBeenCalledWith({
      tdmReservation: "reserved",
    });
    expect(transport.captures).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        status: "reserved",
        sourceUrl: canonicalUrl,
        fileKey: null,
      }),
    );
    expect(transport.attempts).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        outcome: "reserved",
        targetUrl: `${baseUrl}/`,
        captureId: result.captureId,
        errorCode: "TDM_RESERVED",
      }),
    );
    expect(transport.put).not.toHaveBeenCalled();
  },
);

it("applies the blocked-host list before the URJC bootstrap", async () => {
  const transport = setup(canonicalUrl, () => new Response(null));
  const result = await fetchUrjcGuide(transport.src, {
    ...transport.options,
    blockedHosts: ["guides.example.test"],
  });
  expect(result).toMatchObject({ outcome: "failed", attempts: 0 });
  expect(transport.fetchFn).not.toHaveBeenCalled();
  expect(transport.attempts).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ errorCode: "BLOCKED_HOST" }),
  );
});

it("retains raw-byte fallback for a source without the guide PDF guard", async () => {
  const transport = setup(
    `${baseUrl}/other.pdf`,
    () => new Response("%PDF-1.4\n"),
  );
  const result = await fetchSource({
    ...transport.options,
    sourceId: transport.src.id,
  });
  expect(result).toMatchObject({
    outcome: "downloaded",
    normalizerVersion: RAW_BYTES_NORMALIZER_VERSION,
  });
  expect(result.normalizedTextSha256).toBe(result.fileSha256);
});
