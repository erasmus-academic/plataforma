import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractDocument } from "../../extraction/extractor.ts";
import { buildSyntheticXlsx } from "../../extraction/test-xlsx.ts";
import { computeFingerprints } from "../../normalizer.ts";
import { HostRateLimiter } from "../../rate-limiter.ts";
import { RobotsCache } from "../../robots.ts";
import {
  UAM_EPS_OFFER_NORMALIZER_VERSION,
  uamEpsOfferExtractionProfile,
  uamEpsOfferNormalizer,
} from "./uam-eps.ts";
import {
  discoverUamEpsOfferWorkbook,
  parseUamEpsLandingHtml,
  UAM_EPS_OFFER_LANDING_URL,
  UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
} from "./uam-eps-discovery.ts";

function buildFictitiousOfferXlsx(options: {
  creator?: string;
  lastModifiedBy?: string;
  modTime?: number;
  extraColumnL?: string;
  masterSlotG26?: number | null;
  undergradSlotF26?: number;
  observationK18?: string;
  includeAuxiliaryParts?: boolean;
}): Uint8Array {
  return buildSyntheticXlsx({
    modTime: options.modTime ?? 0,
    coreProperties: {
      creator: options.creator ?? "Dr. Autor Ficticio Inicial",
      lastModifiedBy: options.lastModifiedBy ?? "Editora Ficticia Inicial",
      modified: "2026-12-02T08:53:52Z",
    },
    extraEntries:
      options.includeAuxiliaryParts === false
        ? {}
        : {
            "customXml/item1.xml": "<custom>auxiliar-ficticio</custom>",
            "xl/drawings/drawing1.xml": "<drawing>forma-ficticia</drawing>",
          },
    sheets: [
      {
        name: "GCID",
        rows: [
          {
            rowNumber: 5,
            cells: {
              A: "OFERTA DE PLAZAS - CONVOCATORIA ERASMUS+ ESTUDIOS 2027/28 CIENCIA E INGENIERÍA DE DATOS",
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
              G: null,
              H: "Inglés/Húngaro",
              I: "B2 Inglés",
              J: null,
              K:
                options.observationK18 ??
                "BSc courses in English just in the autumn semester.",
              ...(options.extraColumnL ? { L: options.extraColumnL } : {}),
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
              F: options.undergradSlotF26 ?? 2,
              G:
                options.masterSlotG26 === undefined ? 0 : options.masterSlotG26,
              H: "Inglés",
              I: "B2 Inglés",
              J: null,
              K: null,
            },
          },
        ],
      },
    ],
  });
}

describe("UAM EPS offer AR-13 normalizer and XLSX extraction profile (FU-11)", () => {
  it("produces identical AR-13 normalizedTextSha256 when only docProps/core.xml, auxiliary parts, ZIP timestamps or column L change", async () => {
    const fileA = buildFictitiousOfferXlsx({
      creator: "Autor Ficticio Uno",
      lastModifiedBy: "Editora Ficticia Uno",
      modTime: 100,
      extraColumnL: "nota interna A",
      includeAuxiliaryParts: true,
    });
    const fileB = buildFictitiousOfferXlsx({
      creator: "Autor Ficticio Dos Completamente Distinto",
      lastModifiedBy: "Editora Ficticia Dos",
      modTime: 900,
      extraColumnL: "nota interna B distinta",
      includeAuxiliaryParts: false,
    });

    const xlsxMime =
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const sampleUrl = "https://www.uam.es/eps/media/doc/offer-2027-28.xlsx";

    const fpA = await computeFingerprints(
      { bytes: fileA, contentType: xlsxMime, url: sampleUrl },
      uamEpsOfferNormalizer,
    );
    const fpB = await computeFingerprints(
      { bytes: fileB, contentType: xlsxMime, url: sampleUrl },
      uamEpsOfferNormalizer,
    );

    expect(fpA.fileSha256).not.toBe(fpB.fileSha256);
    expect(fpA.normalizedTextSha256).toBe(fpB.normalizedTextSha256);
    expect(fpA.normalizerVersion).toBe(UAM_EPS_OFFER_NORMALIZER_VERSION);
  });

  it("changes AR-13 normalizedTextSha256 when explicit 0 becomes empty (null) or an academic slot count changes", async () => {
    const withZero = buildFictitiousOfferXlsx({ masterSlotG26: 0 });
    const withEmpty = buildFictitiousOfferXlsx({ masterSlotG26: null });
    const withMoreSlots = buildFictitiousOfferXlsx({ undergradSlotF26: 3 });

    const sampleUrl = "https://www.uam.es/eps/media/doc/offer-2027-28.xlsx";

    const fpZero = await computeFingerprints(
      { bytes: withZero, contentType: null, url: sampleUrl },
      uamEpsOfferNormalizer,
    );
    const fpEmpty = await computeFingerprints(
      { bytes: withEmpty, contentType: null, url: sampleUrl },
      uamEpsOfferNormalizer,
    );
    const fpMore = await computeFingerprints(
      { bytes: withMoreSlots, contentType: null, url: sampleUrl },
      uamEpsOfferNormalizer,
    );

    expect(fpZero.normalizedTextSha256).not.toBe(fpEmpty.normalizedTextSha256);
    expect(fpZero.normalizedTextSha256).not.toBe(fpMore.normalizedTextSha256);
  });

  it("falls back safely to fileSha256 on invalid/non-XLSX bytes", async () => {
    const corrupt = new TextEncoder().encode("not-a-valid-xlsx");
    const fp = await computeFingerprints(
      {
        bytes: corrupt,
        contentType: null,
        url: "https://www.uam.es/eps/media/doc/offer-2027-28.xlsx",
      },
      uamEpsOfferNormalizer,
    );
    expect(fp.normalizedTextSha256).toBe(fp.fileSha256);
  });

  it("extracts PII-free fragments with cell locators and counts stripped docProps/auxiliary entries + inline PII", async () => {
    const bytes = buildFictitiousOfferXlsx({
      creator: "Dr. Secreto CoreXml",
      lastModifiedBy: "Sra. Secreta CoreXml",
      observationK18:
        "BSc courses in English. Contact: secreto.ficticio@uam.test",
    });

    const out = await extractDocument({ bytes }, uamEpsOfferExtractionProfile);
    expect(out.fragments.length).toBeGreaterThanOrEqual(4);
    expect(out.pii.breakdown.metadata).toBe(3); // core.xml + customXml + drawing1.xml
    expect(out.pii.breakdown.emails).toBe(1);
    expect(out.pii.totalRemoved).toBe(4);

    const row18Fragment = out.fragments.find(
      (f) => f.locator.selector === "GCID!A18:K18",
    );
    expect(row18Fragment).toBeDefined();
    expect(row18Fragment?.text).toContain("HU FICTICIO12");

    const allFragmentText = out.fragments.map((f) => f.text).join("\n");
    expect(allFragmentText).not.toContain("Dr. Secreto CoreXml");
    expect(allFragmentText).not.toContain("Sra. Secreta CoreXml");
    expect(allFragmentText).not.toContain("secreto.ficticio@uam.test");
  });
});

describe("UAM EPS landing HTML discovery (FU-11, offline local server)", () => {
  let serverUrl = "";
  let closeServer: () => Promise<void>;
  const routes = new Map<
    string,
    (req: IncomingMessage, res: ServerResponse) => void
  >();

  beforeAll(async () => {
    const server = createServer((req, res) => {
      const urlPath = (req.url ?? "/").split("?", 1)[0] ?? "/";
      const handler = routes.get(urlPath);
      if (handler) {
        handler(req, res);
        return;
      }
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("Not Found");
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const addr = server.address() as AddressInfo;
    serverUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
  });

  afterAll(async () => {
    await closeServer();
  });

  it("ignores the separate master-only workbook even in the requested academic year", () => {
    const result = parseUamEpsLandingHtml(
      `<a href="/eps/media/doc/offer-erasmus-master-2027-28.xlsx">Descargar</a>
       <a href="/eps/media/doc/listado-destinos-convocatoria-2027-28.xlsx">Descargar</a>`,
      { academicYear: "2027/28" },
    );

    expect(result.candidates).toHaveLength(1);
    expect(result.selected?.url).toBe(
      "https://www.uam.es/eps/media/doc/listado-destinos-convocatoria-2027-28.xlsx",
    );
    expect(result.status).toBe("matched");
  });

  it("parses 2027/28 XLSX offer link, rejects stale 2026/27 edition and flags text/URL year conflicts", () => {
    const html2027 = `<!doctype html><html><body>
      <a href="/eps/media/doc/999/calendario-examenes.xlsx">Calendario exámenes</a>
      <a href="/eps/media/doc/1607058729836/eps-listado-destinos-y-plazas-convocatoria-erasmus-convocatoria-2027-28.xlsx">Plazas ofertadas Convocatoria 2027/28</a>
      <a href="/eps/media/doc/123/bases.pdf">Bases PDF</a>
    </body></html>`;

    const matched = parseUamEpsLandingHtml(html2027, {
      landingUrl: UAM_EPS_OFFER_LANDING_URL,
      academicYear: "2027-28",
    });
    expect(matched.status).toBe("matched");
    expect(matched.candidates).toHaveLength(1);
    expect(matched.selected).toMatchObject({
      academicYear: "2027-28",
      url: "https://www.uam.es/eps/media/doc/1607058729836/eps-listado-destinos-y-plazas-convocatoria-erasmus-convocatoria-2027-28.xlsx",
      hasYearConflict: false,
    });

    // Stale index page still linking 2026/27 leaves 2027-28 unverifiable.
    const htmlStale = `<!doctype html><html><body>
      <a href="/eps/media/doc/1607000658276/eps-listado-destinos-y-plazas-convocatoria-erasmus-convocatoria-2026-27.xlsx">Plazas ofertadas Convocatoria 2026/27</a>
    </body></html>`;
    const stale = parseUamEpsLandingHtml(htmlStale, {
      landingUrl: UAM_EPS_OFFER_LANDING_URL,
      academicYear: "2027-28",
    });
    expect(stale.status).toBe("academic_year_not_found");
    expect(stale.selected).toBeNull();
    expect(stale.candidates[0]?.academicYear).toBe("2026-27");

    // Link text claims 2027/28 but filename is 2026-27 -> conflict, not selected.
    const htmlConflict = `<!doctype html><html><body>
      <a href="/eps/media/doc/1/eps-listado-destinos-y-plazas-convocatoria-2026-27.xlsx">Plazas ofertadas Convocatoria 2027/28</a>
    </body></html>`;
    const conflict = parseUamEpsLandingHtml(htmlConflict, {
      landingUrl: UAM_EPS_OFFER_LANDING_URL,
      academicYear: "2027-28",
    });
    expect(conflict.status).toBe("academic_year_not_found");
    expect(conflict.selected).toBeNull();
    expect(conflict.candidates[0]?.hasYearConflict).toBe(true);
  });

  it("discovers XLSX via polite HTTP GET respecting robots.txt, TDM reservations and 5s host spacing", async () => {
    routes.clear();
    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("User-agent: *\nAllow: /eps/\nDisallow: /privado/\n");
    });
    routes.set("/eps/internacional/salientes-erasmus", (_req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<html><body><a href="/eps/media/doc/offer-2027-28.xlsx">Plazas ofertadas Convocatoria 2027/28</a></body></html>`,
      );
    });
    routes.set("/eps/reserved", (_req, res) => {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "tdm-reservation": "1",
      });
      res.end("<html><body>Reserved</body></html>");
    });

    let clock = 1_000_000;
    const waited: number[] = [];
    const now = () => clock;
    const sleep = async (ms: number) => {
      waited.push(ms);
      clock += ms;
    };
    const rateLimiter = new HostRateLimiter({ now, sleep });
    const robotsCache = new RobotsCache({ now });

    const okRes = await discoverUamEpsOfferWorkbook({
      landingUrl: `${serverUrl}/eps/internacional/salientes-erasmus`,
      academicYear: "2027-28",
      allowPrivateAddresses: true,
      minIntervalSeconds: 1, // caller attempts < 5s -> floored to 5s!
      rateLimiter,
      robotsCache,
      now,
      sleep,
    });
    expect(okRes.outcome).toBe("ok");
    expect(okRes.status).toBe("matched");
    expect(okRes.selected?.url).toBe(
      `${serverUrl}/eps/media/doc/offer-2027-28.xlsx`,
    );
    expect(
      waited.some((ms) => ms >= UAM_EPS_OFFER_MIN_INTERVAL_SECONDS * 1000),
    ).toBe(true);

    const disallowed = await discoverUamEpsOfferWorkbook({
      landingUrl: `${serverUrl}/privado/salientes`,
      allowPrivateAddresses: true,
      rateLimiter,
      robotsCache,
      now,
      sleep,
    });
    expect(disallowed.outcome).toBe("robots_disallowed");

    const reserved = await discoverUamEpsOfferWorkbook({
      landingUrl: `${serverUrl}/eps/reserved`,
      allowPrivateAddresses: true,
      rateLimiter,
      robotsCache,
      now,
      sleep,
    });
    expect(reserved.outcome).toBe("reserved");
  });
});
