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
import { getCaptureFileStore } from "@ea/files";
import { closeJobs, drain, enqueue } from "@ea/jobs";
import {
  discoverUamEpsOfferWorkbook,
  fetchRegisteredSourceWithConnector,
  getLatestExtractionForCapture,
  HostRateLimiter,
  listCapturesForSource,
  listFragmentsForExtraction,
  RobotsCache,
  registerSource,
  sourceFetchJob,
  UAM_EPS_OFFER_CONNECTOR_ID,
  UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
  UAM_EPS_OFFER_NORMALIZER_VERSION,
  uamEpsOfferConnector,
} from "@ea/sources";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHandlers } from "../../apps/worker/src/handlers.ts";
import { buildSyntheticXlsx } from "../../packages/core/sources/src/extraction/test-xlsx.ts";
import { closeSql } from "./helpers.ts";

type RouteHandler = (req: IncomingMessage, res: ServerResponse) => void;

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

let serverUrl = "";
let closeServer: () => Promise<void>;
let filesDir = "";
const routes = new Map<string, RouteHandler>();
const seenRequests: {
  method: string | undefined;
  url: string;
  ifModifiedSince: string | undefined;
}[] = [];

beforeAll(async () => {
  filesDir = await mkdtemp(join(tmpdir(), "ea-offer-connectors-it-"));
  const server = createServer((req, res) => {
    const reqUrl = req.url ?? "/";
    seenRequests.push({
      method: req.method,
      url: reqUrl,
      ifModifiedSince: req.headers["if-modified-since"],
    });
    const pathname = reqUrl.split("?", 1)[0] ?? "/";
    const handler = routes.get(reqUrl) ?? routes.get(pathname);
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
  closeServer = () =>
    new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
});

afterAll(async () => {
  await closeServer();
  await rm(filesDir, { recursive: true, force: true });
  await closeJobs();
  await closeDb();
  await closeSql();
});

function virtualClock() {
  let clock = 8_000_000;
  const waited: number[] = [];
  const now = () => clock;
  const sleep = async (ms: number) => {
    waited.push(ms);
    clock += ms;
  };
  return {
    now,
    sleep,
    waited,
    rateLimiter: new HostRateLimiter({ now, sleep }),
    robotsCache: new RobotsCache({ now }),
  };
}

function makeSyntheticOfferXlsx(options: {
  creator: string;
  lastModifiedBy: string;
  bergenUndergradSlots: number;
}): Uint8Array {
  return buildSyntheticXlsx({
    coreProperties: {
      creator: options.creator,
      lastModifiedBy: options.lastModifiedBy,
      title: "Oferta ficticia UAM EPS 2027/28",
    },
    extraEntries: {
      "customXml/item1.xml":
        "<custom><secret>interno.ficticio@uam.test</secret></custom>",
      "xl/drawings/drawing1.xml": "<drawing>logo-ficticio</drawing>",
    },
    sheets: [
      {
        name: "GCID",
        rows: [
          {
            rowNumber: 5,
            cells: {
              A: "OFERTA DE PLAZAS - CONVOCATORIA ERASMUS+ ESTUDIOS  2027/28 CIENCIA E INGENIERÍA DE DATOS",
            },
          },
          {
            rowNumber: 6,
            cells: {
              A: "Código",
              B: "Universidad",
              C: "Centro que figura en los acuerdos",
              D: "Área ISCED",
              E: "Meses (de cada plaza)",
              F: "Grado",
              G: "Máster",
              H: "Idioma docencia",
              I: "Certificado de idioma",
              J: "Solo año completo",
              K: "Observaciones específicas de la universidad",
            },
          },
          { rowNumber: 17, cells: { A: "Hungría" } },
          {
            rowNumber: 18,
            cells: {
              A: "HU FICTICIO12",
              B: "Fictitious Catholic University",
              C: "Faculty of IT and Bionics",
              D: "610",
              E: 5,
              F: 4,
              G: { emptyTag: true },
              H: "Inglés/Húngaro",
              I: "B2 Inglés (1)",
              J: null,
              K: "BSc courses in English in autumn. Dudas: dudas.ficticias@uam.test",
            },
          },
          { rowNumber: 25, cells: { A: "Noruega" } },
          {
            rowNumber: 26,
            cells: {
              A: "N FICTICIO01",
              B: "Fictitious University of Bergen",
              C: "Department of Informatics",
              D: "610",
              E: 10,
              F: options.bergenUndergradSlots,
              G: 0,
              H: "Inglés",
              I: "B2 Inglés",
              J: "No",
              K: null,
            },
          },
          {
            rowNumber: 34,
            cells: {
              A: "(1) Certificado B2 requerido antes de la nominación.",
            },
          },
        ],
      },
    ],
  });
}

describe("UAM EPS offer XLSX connector end-to-end (I3-02, FU-11)", () => {
  it("discovers XLSX from landing HTML, captures and extracts without docProps PII, revalidates with HTTP 304 and deduplicates core.xml changes via AR-13", async () => {
    routes.clear();
    seenRequests.length = 0;

    const xlsxPath =
      "/eps/media/doc/1607058729836/eps-listado-destinos-y-plazas-convocatoria-erasmus-convocatoria-2027-28.xlsx";
    let currentLastModified = "Wed, 02 Dec 2026 08:53:52 GMT";
    let currentBytes = makeSyntheticOfferXlsx({
      creator: "Dr. Autor CoreXml Ficticio Uno",
      lastModifiedBy: "Dña. Editora CoreXml Ficticia Uno",
      bergenUndergradSlots: 2,
    });

    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("User-agent: *\nAllow: /\n");
    });

    routes.set("/eps/internacional/salientes-erasmus", (_req, res) => {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "last-modified": currentLastModified,
      });
      res.end(`<!doctype html><html lang="es"><body>
        <h1>Movilidad saliente EPS</h1>
        <a href="${xlsxPath}">Plazas ofertadas Convocatoria 2027/28</a>
      </body></html>`);
    });

    routes.set(xlsxPath, (req, res) => {
      if (req.headers["if-modified-since"] === currentLastModified) {
        res.writeHead(304, { "last-modified": currentLastModified });
        res.end();
        return;
      }
      res.writeHead(200, {
        "content-type": XLSX_MIME,
        "last-modified": currentLastModified,
      });
      res.end(Buffer.from(currentBytes));
    });

    const files = getCaptureFileStore({
      FILES_DRIVER: "local",
      FILES_LOCAL_DIR: filesDir,
    });
    const clock = virtualClock();
    const sharedOpts = {
      files,
      allowPrivateAddresses: true,
      rateLimiter: clock.rateLimiter,
      robotsCache: clock.robotsCache,
      now: clock.now,
      sleep: clock.sleep,
    };

    // 1. Discover the 2027/28 offer workbook from the Spanish EPS landing page.
    const discovered = await discoverUamEpsOfferWorkbook({
      landingUrl: `${serverUrl}/eps/internacional/salientes-erasmus`,
      academicYear: "2027-28",
      ...sharedOpts,
    });
    expect(discovered.outcome).toBe("ok");
    expect(discovered.status).toBe("matched");
    expect(discovered.selected?.url).toBe(`${serverUrl}${xlsxPath}`);

    // 2. Register source and run worker `sources.fetch` -> `sources.extract`.
    const src = await registerSource({
      institutionId: randomUUID(),
      url: discovered.selected?.url ?? "",
      kind: "index",
      connector: UAM_EPS_OFFER_CONNECTOR_ID,
      minIntervalSeconds: UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
      allowPrivateAddresses: true,
    });

    const handlers = createHandlers({
      sourceFetch: sharedOpts,
      sourceExtract: { files },
    });

    await enqueue(sourceFetchJob, { sourceId: src.id });
    await drain(handlers, { pollIntervalMs: 25 });

    const capturesAfterFirst = await listCapturesForSource(src.id);
    expect(capturesAfterFirst).toHaveLength(1);
    const firstCapture = capturesAfterFirst[0];
    expect(firstCapture?.status).toBe("downloaded");
    expect(firstCapture?.lastModified).toBe("Wed, 02 Dec 2026 08:53:52 GMT");
    expect(firstCapture?.normalizerVersion).toBe(
      UAM_EPS_OFFER_NORMALIZER_VERSION,
    );
    expect(firstCapture?.fileKey?.startsWith("captures/")).toBe(true);

    // Extraction & fragments: docProps/core.xml + customXml + drawings + inline email stripped.
    const extraction = await getLatestExtractionForCapture(
      firstCapture?.id ?? "",
    );
    expect(extraction).not.toBeNull();
    expect(extraction?.piiBreakdown.metadata).toBe(3);
    expect(extraction?.piiBreakdown.emails).toBe(1);
    expect(extraction?.piiRemovedCount).toBe(4);

    const fragments = await listFragmentsForExtraction(extraction?.id ?? "");
    expect(fragments.length).toBeGreaterThanOrEqual(4);
    const joinedFragments = fragments.map((f) => f.text).join("\n");
    expect(joinedFragments).toContain("HU FICTICIO12");
    expect(joinedFragments).toContain("N FICTICIO01");
    expect(joinedFragments).not.toContain("Dr. Autor CoreXml Ficticio Uno");
    expect(joinedFragments).not.toContain("Dña. Editora CoreXml Ficticia Uno");
    expect(joinedFragments).not.toContain("interno.ficticio@uam.test");
    expect(joinedFragments).not.toContain("dudas.ficticias@uam.test");

    // Structured workbook parse from stored bytes preserves explicit 0 vs null and footnotes.
    const storedBytes = await files.get(firstCapture?.fileKey ?? "");
    const parsedOffer = uamEpsOfferConnector.parseWorkbook(storedBytes, {
      expectedAcademicYear: "2027-28",
    });
    expect(parsedOffer.academicYearsDetected).toEqual(["2027-28"]);
    expect(parsedOffer.sheets[0]?.rows[0]?.masterSlots).toBeNull();
    expect(parsedOffer.sheets[0]?.rows[0]?.resolvedFootnotes[0]?.locator.cell).toBe(
      "GCID!A34",
    );
    expect(parsedOffer.sheets[0]?.rows[1]?.masterSlots).toBe(0);

    // 3. Revalidate against Last-Modified -> server receives If-Modified-Since and replies HTTP 304.
    const revalidated = await fetchRegisteredSourceWithConnector(
      src.id,
      sharedOpts,
    );
    expect(revalidated.outcome).toBe("not_modified");
    expect(revalidated.httpStatus).toBe(304);
    expect(revalidated.storedNewCapture).toBe(false);
    expect(revalidated.captureId).toBe(firstCapture?.id);
    expect(
      seenRequests.some(
        (r) =>
          r.url === xlsxPath &&
          r.ifModifiedSince === "Wed, 02 Dec 2026 08:53:52 GMT",
      ),
    ).toBe(true);
    expect(await listCapturesForSource(src.id)).toHaveLength(1);

    // 4. Server updates Last-Modified and changes ONLY docProps/core.xml author -> AR-13 deduplicates!
    currentLastModified = "Thu, 03 Dec 2026 09:00:00 GMT";
    currentBytes = makeSyntheticOfferXlsx({
      creator: "Dr. Otro Autor CoreXml Ficticio Dos",
      lastModifiedBy: "Sra. Otra Editora CoreXml Dos",
      bergenUndergradSlots: 2,
    });

    const metadataOnlyChange = await fetchRegisteredSourceWithConnector(
      src.id,
      sharedOpts,
    );
    expect(metadataOnlyChange.outcome).toBe("unchanged");
    expect(metadataOnlyChange.httpStatus).toBe(200);
    expect(metadataOnlyChange.storedNewCapture).toBe(false);
    expect(metadataOnlyChange.captureId).toBe(firstCapture?.id);
    expect(metadataOnlyChange.fileSha256).not.toBe(firstCapture?.fileSha256);
    expect(metadataOnlyChange.normalizedTextSha256).toBe(
      firstCapture?.normalizedTextSha256,
    );
    expect(await listCapturesForSource(src.id)).toHaveLength(1);

    // 5. Real academic change (Bergen slots 2 -> 3) -> stores a new immutable capture.
    currentLastModified = "Fri, 04 Dec 2026 10:00:00 GMT";
    currentBytes = makeSyntheticOfferXlsx({
      creator: "Dr. Otro Autor CoreXml Ficticio Dos",
      lastModifiedBy: "Sra. Otra Editora CoreXml Dos",
      bergenUndergradSlots: 3,
    });

    const academicChange = await fetchRegisteredSourceWithConnector(
      src.id,
      sharedOpts,
    );
    expect(academicChange.outcome).toBe("downloaded");
    expect(academicChange.storedNewCapture).toBe(true);
    expect(academicChange.captureId).not.toBe(firstCapture?.id);
    expect(academicChange.normalizedTextSha256).not.toBe(
      firstCapture?.normalizedTextSha256,
    );
    expect(await listCapturesForSource(src.id)).toHaveLength(2);
  });
});
