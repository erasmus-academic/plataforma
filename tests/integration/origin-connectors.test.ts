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
  buildUrjcGuideUrl,
  discoverUamGuides,
  discoverUrjcGuides,
  getCapturePurge,
  getLatestExtractionForCapture,
  getSourceById,
  HostRateLimiter,
  listCapturesForSource,
  listExtractionsForCapture,
  listFetchAttemptsForSource,
  listFragmentsForExtraction,
  purgeOriginals,
  RobotsCache,
  registerSource,
  sourceExtractJob,
  sourceFetchJob,
  UAM_CONNECTOR_ID,
  UAM_MIN_INTERVAL_SECONDS,
  UAM_NORMALIZER_VERSION,
  URJC_CONNECTOR_ID,
  URJC_MIN_INTERVAL_SECONDS,
  URJC_NORMALIZER_VERSION,
} from "@ea/sources";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHandlers } from "../../apps/worker/src/handlers.ts";
import { buildSyntheticPdf } from "../../packages/core/sources/src/extraction/test-pdf.ts";
import { closeSql, sql } from "./helpers.ts";

type RouteHandler = (
  req: IncomingMessage,
  body: string,
  res: ServerResponse,
) => void;

let serverUrl = "";
let closeServer: () => Promise<void>;
let filesDir = "";
const routes = new Map<string, RouteHandler>();
const seenRequests: {
  method: string | undefined;
  url: string;
  cookie: string | undefined;
  body: string;
}[] = [];

beforeAll(async () => {
  filesDir = await mkdtemp(join(tmpdir(), "ea-origin-connectors-it-"));
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const reqUrl = req.url ?? "/";
      seenRequests.push({
        method: req.method,
        url: reqUrl,
        cookie: req.headers.cookie,
        body,
      });
      const pathname = reqUrl.split("?", 1)[0] ?? "/";
      const handler = routes.get(reqUrl) ?? routes.get(pathname);
      if (handler) {
        handler(req, body, res);
        return;
      }
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("Not Found");
    });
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
  let clock = 2_000_000;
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

function makeUrjcPdf(signatureSeq: number): Uint8Array {
  return buildSyntheticPdf({
    author: "Dr. Metadato URJC Ficticio",
    title: "Guía Docente URJC Ficticia",
    pages: [
      [
        "Guía Docente - Curso 2026-27",
        "I.-Identificación de la Asignatura",
        "Código: 2034030",
        "Nombre de la asignatura: Calidad del Software Ficticia",
        "Tipo: Obligatoria",
        "Período de impartición: 3 curso, 2Q semestre",
        "Nº de créditos: 6",
        "Idioma en el que se imparte: Castellano",
        `Fecha firma: 01-12-2026 12:00:0${signatureSeq} | Hash: deadbeef0000000${signatureSeq}`,
      ],
      [
        "III.-Resultados de Aprendizaje",
        "Diseñar planes de verificación y pruebas automatizadas sobre sistemas reales.",
        "IV.-Contenido",
        "Tema 1: Calidad del software, métricas y pruebas unitarias.",
        "Tema 2: Análisis estático y pruebas de integración. Soporte: soporte.ficticio@urjc.test",
        `Fecha firma: 01-12-2026 12:00:0${signatureSeq} | Hash: deadbeef0000000${signatureSeq}`,
      ],
      [
        "IX.-Profesorado",
        "Nombre y apellidos: Prof. Docente Oculto URJC",
        "Correo electrónico: docente.oculto@urjc.test",
        "Teléfono: +34 91 555 99 00",
        "Perfil: https://gestion2.urjc.es/pdi/ver/docente-oculto",
        "Departamento: Informática Ficticia",
        `Fecha firma: 01-12-2026 12:00:0${signatureSeq} | Hash: deadbeef0000000${signatureSeq}`,
      ],
    ],
  });
}

describe("URJC & UAM origin connectors and worker fetch/extract pipeline (I1-09)", () => {
  it.each([
    { label: "PDF header alone", body: "%PDF-1.4\n", status: 200 },
    {
      label: "truncated PDF",
      body: Buffer.from(makeUrjcPdf(1)).subarray(0, -6),
      status: 200,
    },
    {
      label: "partial PDF response",
      body: Buffer.from(makeUrjcPdf(1)),
      status: 206,
    },
    {
      label: "TDM meta in a response labeled PDF",
      body: '<meta name="tdm-reservation" content="1">',
      status: 200,
      reserveAt: "POST",
    },
    {
      label: "TDM meta in a bootstrap response labeled PDF",
      body: '<meta name="tdm-reservation" content="1">',
      status: 200,
      reserveAt: "GET",
    },
  ])(
    "records $label without storing bytes or enqueuing extraction",
    async ({ body, status, reserveAt }) => {
      const host = `https://${randomUUID()}.example.test`;
      const baseUrl = `${host}/guides`;
      const endpoint = `${baseUrl}/pdfGuia.jsp`;
      const directory = `${baseUrl}/`;
      const reserved = reserveAt !== undefined;
      const fetchFn = vi.fn<typeof fetch>(async (url, init) => {
        switch (String(url)) {
          case `${host}/robots.txt`:
            return new Response(null, { status: 404 });
          case directory:
            expect(init?.method).toBe("GET");
            if (reserveAt !== "GET") {
              return new Response(null, {
                headers: { "set-cookie": "JSESSIONID=SYNTHETIC; Path=/guides" },
              });
            }
            break;
          case endpoint:
            expect(init?.method).toBe("POST");
            expect(new Headers(init?.headers).get("cookie")).toBe(
              "JSESSIONID=SYNTHETIC",
            );
            break;
          default:
            throw new Error("unexpected synthetic request");
        }
        return new Response(body, {
          status,
          headers: { "content-type": "application/pdf" },
        });
      });
      const src = await registerSource({
        institutionId: randomUUID(),
        url: buildUrjcGuideUrl({
          baseUrl,
          academicYear: "2026-27",
          planCode: "9900",
          subjectCode: "9900001",
        }),
        kind: "pdf",
        connector: URJC_CONNECTOR_ID,
        minIntervalSeconds: URJC_MIN_INTERVAL_SECONDS,
      });
      const files = getCaptureFileStore({
        FILES_DRIVER: "local",
        FILES_LOCAL_DIR: filesDir,
      });
      const put = vi.spyOn(files, "put");
      const handlers = createHandlers({
        sourceFetch: {
          ...virtualClock(),
          fetchFn,
          files,
          lookupAddresses: async () => ["93.184.216.34"],
        },
      });
      try {
        expect(
          (await enqueue(sourceFetchJob, { sourceId: src.id })).enqueued,
        ).toBe(true);
        expect(await drain(handlers)).toEqual({ completed: 1, failed: 0 });
        expect(put).not.toHaveBeenCalled();
      } finally {
        put.mockRestore();
      }

      const captures = await listCapturesForSource(src.id);
      expect(captures).toEqual(
        reserved
          ? [
              expect.objectContaining({
                status: "reserved",
                sourceUrl: src.url,
                fileKey: null,
                fileSha256: null,
              }),
            ]
          : [],
      );
      if (reserved) {
        expect(await getSourceById(src.id)).toMatchObject({
          tdmReservation: "reserved",
        });
      }
      expect(await listFetchAttemptsForSource(src.id)).toEqual([
        expect.objectContaining({
          targetUrl: reserveAt === "GET" ? directory : endpoint,
          outcome: reserved ? "reserved" : "failed",
          httpStatus: status,
          errorCode: reserved ? "TDM_RESERVED" : "INVALID_GUIDE_PDF",
          captureId: captures[0]?.id ?? null,
        }),
      ]);
      expect(
        fetchFn.mock.calls.filter(([, init]) => init?.method === "POST"),
      ).toHaveLength(reserveAt === "GET" ? 0 : 1);
    },
  );

  it("runs URJC discovery, worker sources.fetch -> sources.extract, AR-13 dedup, PII stripping and original retention", async () => {
    routes.clear();
    seenRequests.length = 0;
    let pdfDownloadCount = 0;

    routes.set("/robots.txt", (_req, _body, res) => {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("Not Found");
    });
    routes.set("/guiasdocentes/", (_req, _body, res) => {
      res.writeHead(200, {
        "content-type": "text/html; charset=ISO-8859-1",
        "set-cookie": "JSESSIONID=URJC_SIM_COOKIE_42; Path=/guiasdocentes",
      });
      res.end("<html><body>Portal guías URJC ficticio</body></html>");
    });
    routes.set(
      "/guiasdocentes/getAsignaturasAlumnoAjax.jsp",
      (req, _body, res) => {
        if (req.headers.cookie !== "JSESSIONID=URJC_SIM_COOKIE_42") {
          res.writeHead(403);
          res.end("no cookie");
          return;
        }
        res.writeHead(200, {
          "content-type": "application/xml; charset=ISO-8859-1",
        });
        res.end(
          `<asignaturas>
            <asignatura cod='2034030'>CALIDAD DEL SOFTWARE FICTICIA</asignatura>
            <asignatura cod='2034031'>ASIGNATURA EN BORRADOR</asignatura>
          </asignaturas>`,
        );
      },
    );
    routes.set("/guiasdocentes/mostrarGuias.jsp", (req, _body, res) => {
      if (req.headers.cookie !== "JSESSIONID=URJC_SIM_COOKIE_42") {
        res.writeHead(403);
        res.end("no cookie");
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=ISO-8859-1" });
      res.end(`<table>
        <tr><th>Código</th><th>Asignatura</th><th>Estado</th></tr>
        <tr><td>2034030</td><td>CALIDAD DEL SOFTWARE FICTICIA</td><td>Finalizada</td></tr>
        <tr><td>2034031</td><td>ASIGNATURA EN BORRADOR</td><td>Pendiente</td></tr>
      </table>`);
    });
    routes.set("/guiasdocentes/pdfGuia.jsp", (req, body, res) => {
      if (req.method !== "POST") {
        res.writeHead(405);
        res.end("Method Not Allowed");
        return;
      }
      if (req.headers.cookie !== "JSESSIONID=URJC_SIM_COOKIE_42") {
        res.writeHead(403);
        res.end("no cookie");
        return;
      }
      const params = new URLSearchParams(body);
      expect(params.get("txtAsignatura")).toBe("2034030");
      expect(params.get("txtTitulacion")).toBe("2034");
      expect(params.get("txtCursoAcademico")).toBe("2026-27");
      pdfDownloadCount++;
      const pdfBytes = makeUrjcPdf(pdfDownloadCount);
      res.writeHead(200, {
        "content-type":
          pdfDownloadCount === 1
            ? "application/octet-stream"
            : "application/pdf",
      });
      res.end(Buffer.from(pdfBytes));
    });

    const store = getCaptureFileStore({
      FILES_DRIVER: "local",
      FILES_LOCAL_DIR: filesDir,
    });
    const clock = virtualClock();

    // 1. Discover finalized guides on the simulated URJC server.
    const discovered = await discoverUrjcGuides({
      baseUrl: `${serverUrl}/guiasdocentes`,
      planCode: "2034",
      academicYear: "2026-27",
      allowPrivateAddresses: true,
      rateLimiter: clock.rateLimiter,
      robotsCache: clock.robotsCache,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(discovered.outcome).toBe("ok");
    expect(discovered.guides).toHaveLength(1);
    const guide = discovered.guides[0];
    if (!guide) throw new Error("expected discovered URJC guide");

    // 2. Register the guide source and drain worker handlers via pg-boss.
    const src = await registerSource({
      institutionId: randomUUID(),
      url: guide.guideUrl,
      kind: "pdf",
      connector: URJC_CONNECTOR_ID,
      minIntervalSeconds: URJC_MIN_INTERVAL_SECONDS,
      allowPrivateAddresses: true,
    });

    const workerHandlers = createHandlers({
      sourceFetch: {
        files: store,
        allowPrivateAddresses: true,
        rateLimiter: clock.rateLimiter,
        robotsCache: clock.robotsCache,
        now: clock.now,
        sleep: clock.sleep,
      },
      sourceExtract: {
        files: store,
      },
    });

    const logChunks: string[] = [];
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation((chunk) => {
        logChunks.push(String(chunk));
        return true;
      });

    try {
      const queued = await enqueue(sourceFetchJob, { sourceId: src.id });
      expect(queued.enqueued).toBe(true);
      const firstDrain = await drain(workerHandlers);
      // Both `sources.fetch` and chained `sources.extract` executed cleanly.
      expect(firstDrain).toEqual({ completed: 2, failed: 0 });
    } finally {
      stdoutSpy.mockRestore();
    }

    // Worker logs carry only IDs/outcomes — never PII or session cookies.
    const logsText = logChunks.join("");
    for (const forbidden of [
      "Docente Oculto URJC",
      "docente.oculto@urjc.test",
      "soporte.ficticio@urjc.test",
      "URJC_SIM_COOKIE_42",
    ]) {
      expect(logsText).not.toContain(forbidden);
    }

    const captures = await listCapturesForSource(src.id);
    expect(captures).toHaveLength(1);
    const cap = captures[0];
    if (!cap) throw new Error("expected stored URJC capture");
    expect(cap.status).toBe("downloaded");
    expect(cap.normalizerVersion).toBe(URJC_NORMALIZER_VERSION);
    expect(cap.fileKey).toMatch(/^captures\/[0-9a-f]{64}$/);
    expect(await store.exists(cap.fileKey as string)).toBe(true);

    const ext = await getLatestExtractionForCapture(cap.id);
    expect(ext).not.toBeNull();
    expect(ext?.extractedFields.code).toBe("2034030");
    expect(ext?.extractedFields.title).toBe("Calidad del Software Ficticia");
    expect(ext?.extractedFields.credits).toEqual({
      value: "6",
      system: "ECTS",
      raw: "6",
    });
    expect(ext?.extractedFields.period).toBe("3 curso, 2Q semestre");
    expect(ext?.extractedFields.languages).toEqual(["Castellano"]);
    expect(ext?.extractedFields.learningOutcomes).toContain("verificación");
    expect(ext?.extractedFields.contents).toContain("pruebas unitarias");
    expect(ext?.qualityReport.needsReview).toBe(false);
    expect(ext?.piiRemovedCount).toBeGreaterThanOrEqual(3);

    const fragments = await listFragmentsForExtraction(ext?.id as string);
    expect(fragments.length).toBeGreaterThanOrEqual(5);
    const { rows: dbFragments } = await sql().query<{ text: string }>(
      "SELECT text FROM sources.fragment WHERE extraction_id = $1",
      [ext?.id],
    );
    const allFragmentText = dbFragments.map((r) => r.text).join("\n");
    for (const forbidden of [
      "Metadato URJC",
      "IX.-Profesorado",
      "Docente Oculto URJC",
      "docente.oculto@urjc.test",
      "soporte.ficticio@urjc.test",
      "555 99 00",
      "gestion2.urjc.es/pdi",
      "Fecha firma",
      "deadbeef",
    ]) {
      expect(allFragmentText).not.toContain(forbidden);
      expect(JSON.stringify(ext?.extractedFields)).not.toContain(forbidden);
    }

    // 3. Second fetch returns a newly signed PDF -> AR-13 deduplication keeps ONE capture!
    const queuedAgain = await enqueue(sourceFetchJob, { sourceId: src.id });
    expect(queuedAgain.enqueued).toBe(true);
    const secondDrain = await drain(workerHandlers);
    // Only `sources.fetch` ran; no duplicate `sources.extract` enqueued.
    expect(secondDrain).toEqual({ completed: 1, failed: 0 });
    expect(pdfDownloadCount).toBe(2);
    expect(await listCapturesForSource(src.id)).toHaveLength(1);
    expect(await listExtractionsForCapture(cap.id)).toHaveLength(1);

    // 4. Re-running `sources.extract` for the same capture is strictly idempotent.
    const requeueExtract = await enqueue(sourceExtractJob, {
      captureId: cap.id,
    });
    expect(requeueExtract.enqueued).toBe(true);
    expect(await drain(workerHandlers)).toEqual({ completed: 1, failed: 0 });
    expect(await listExtractionsForCapture(cap.id)).toHaveLength(1);

    // 5. All URJC waits honored the 10-second floor (FU-01).
    expect(
      clock.waited.every((ms) => ms >= URJC_MIN_INTERVAL_SECONDS * 1_000),
    ).toBe(true);

    // 6. Retention compatibility (D18 / I1-16): purging an expired original keeps extraction & fragments intact.
    await sql().query(
      "UPDATE sources.capture SET captured_at = now() - interval '95 days' WHERE id = $1",
      [cap.id],
    );
    const purgeResult = await purgeOriginals({ files: store });
    expect(purgeResult.purgedCaptures).toBeGreaterThanOrEqual(1);
    expect(await getCapturePurge(cap.id)).not.toBeNull();
    expect(await store.exists(cap.fileKey as string)).toBe(false);
    expect(await listFragmentsForExtraction(ext?.id as string)).toHaveLength(
      fragments.length,
    );
  });

  it("runs UAM ISO-8859-1 discovery (without teachers), worker POST fetch -> Spanish-only extract and safeguards", async () => {
    routes.clear();
    seenRequests.length = 0;

    routes.set("/robots.txt", (_req, _body, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(
        "User-agent: *\nDisallow: /doa/consultaPublica/blocked\nAllow: /\n",
      );
    });
    routes.set(
      "/doa/consultaPublica/look[conpub]BuscarPubGuiaDocAs",
      (_req, _body, res) => {
        res.writeHead(200, { "content-type": "text/html; charset=ISO-8859-1" });
        res.end(
          Buffer.from(
            `<!DOCTYPE html><html><head><meta charset="ISO-8859-1"></head><body>
              <form name="formu_Edi" action="look[conpub]MostrarPubGuiaDocAs" method="post">
                <input type="hidden" name="_anoAcademico" value="2026" />
                <input type="hidden" name="_centroDesc" value="Escuela Politécnica Superior" />
                <input type="hidden" name="_codigoPlan" value="771" />
              </form>
              <table>
                <tr><th>Curso</th><th>Código</th><th>Asignatura</th><th>Créditos</th><th>Semestre</th><th>Docentes</th><th>Idioma</th></tr>
                <tr>
                  <td>3</td><td>20077</td>
                  <td>Aprendizaje Automático Ficticio
                    <form name="formu_Edi"><input type="hidden" name="_codAsignatura" value="20077" /><input type="hidden" name="_numGrupos" value="2" /></form>
                  </td>
                  <td>6.0</td><td>2</td><td>Dra. Profesora Oculta Listado</td><td>Español</td>
                </tr>
              </table>
            </body></html>`,
            "latin1",
          ),
        );
      },
    );
    routes.set(
      "/doa/consultaPublica/look[conpub]MostrarPubGuiaDocAs",
      (req, body, res) => {
        if (req.method !== "POST") {
          res.writeHead(405);
          res.end("Method Not Allowed");
          return;
        }
        const params = new URLSearchParams(body);
        expect(params.get("_codAsignatura")).toBe("20077");
        expect(params.get("_anoAcademico")).toBe("2026");
        expect(params.get("_codigoPlan")).toBe("771");
        res.writeHead(200, { "content-type": "text/html; charset=ISO-8859-1" });
        res.end(
          Buffer.from(
            `<!DOCTYPE html><html lang="es"><head><meta charset="ISO-8859-1"></head><body>
              <div id="tab-en" data-lang="en">
                <h1>Wrong English Auto Translation</h1>
                <dl>
                  <dt>1.6. Number of ECTS credits</dt><dd>99.0</dd>
                  <dt>1.7. Language of instruction</dt><dd>English</dd>
                </dl>
                <h2>1.13. Contents</h2><p>Erroneous machine translation text.</p>
              </div>
              <div id="tab-es" data-lang="es">
                <h1 class="titulo-asignatura">Aprendizaje Automático Ficticio</h1>
                <table>
                  <tr><th>Código</th><td>20077</td></tr>
                  <tr><th>1.5. Semestre</th><td>Segundo semestre</td></tr>
                  <tr><th>1.6. Número de créditos ECTS</th><td>6.0</td></tr>
                  <tr><th>1.7. Idioma</th><td>Español</td></tr>
                </table>
                <h2>1.11. Coordinador/a</h2>
                <p>Dr. Coordinador Ficticio UAM · https://autoservicio.uam.es/paginas-blancas/persona-42 · coord.ficticio@uam.test · +34 91 555 66 77</p>
                <h2>1.12. Competencias y resultados de aprendizaje</h2>
                <p>Evaluar modelos predictivos con validación cruzada rigurosa.</p>
                <h2>1.13. Contenidos</h2>
                <p>Bloque 1: Aprendizaje supervisado y regularización.</p>
                <p>Bloque 2: Métodos no supervisados y reducción de dimensionalidad.</p>
              </div>
            </body></html>`,
            "latin1",
          ),
        );
      },
    );
    routes.set("/doa/consultaPublica/reserved-guide", (_req, _body, res) => {
      res.writeHead(200, {
        "content-type": "text/html; charset=ISO-8859-1",
        "tdm-reservation": "1",
      });
      res.end("<html><body>Reserved guide</body></html>");
    });

    const store = getCaptureFileStore({
      FILES_DRIVER: "local",
      FILES_LOCAL_DIR: filesDir,
    });
    const clock = virtualClock();

    // 1. Discover UAM guide from ISO-8859-1 listing without teacher names.
    const discovered = await discoverUamGuides({
      baseUrl: `${serverUrl}/doa/consultaPublica`,
      academicYear: "2026-27",
      centreCode: "350",
      planCode: "771",
      allowPrivateAddresses: true,
      rateLimiter: clock.rateLimiter,
      robotsCache: clock.robotsCache,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(discovered.outcome).toBe("ok");
    expect(discovered.droppedTeacherCells).toBe(1);
    expect(discovered.guides).toHaveLength(1);
    expect(JSON.stringify(discovered)).not.toContain(
      "Profesora Oculta Listado",
    );

    const guide = discovered.guides[0];
    if (!guide) throw new Error("expected discovered UAM guide");

    // 2. Register UAM guide source and run worker fetch -> extract chain.
    const src = await registerSource({
      institutionId: randomUUID(),
      url: guide.guideUrl,
      kind: "html",
      connector: UAM_CONNECTOR_ID,
      minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
      allowPrivateAddresses: true,
    });

    const workerHandlers = createHandlers({
      sourceFetch: {
        files: store,
        allowPrivateAddresses: true,
        rateLimiter: clock.rateLimiter,
        robotsCache: clock.robotsCache,
        now: clock.now,
        sleep: clock.sleep,
      },
      sourceExtract: {
        files: store,
      },
    });

    await enqueue(sourceFetchJob, { sourceId: src.id });
    expect(await drain(workerHandlers)).toEqual({ completed: 2, failed: 0 });

    const captures = await listCapturesForSource(src.id);
    expect(captures).toHaveLength(1);
    const cap = captures[0];
    if (!cap) throw new Error("expected stored UAM capture");
    expect(cap.normalizerVersion).toBe(UAM_NORMALIZER_VERSION);

    const ext = await getLatestExtractionForCapture(cap.id);
    expect(ext?.extractedFields.code).toBe("20077");
    expect(ext?.extractedFields.title).toBe("Aprendizaje Automático Ficticio");
    expect(ext?.extractedFields.credits).toEqual({
      value: "6.0",
      system: "ECTS",
      raw: "6.0",
    });
    expect(ext?.extractedFields.period).toBe("Segundo semestre");
    expect(ext?.extractedFields.languages).toEqual(["Español"]);
    expect(ext?.extractedFields.learningOutcomes).toContain(
      "validación cruzada",
    );
    expect(ext?.extractedFields.contents).toContain("Aprendizaje supervisado");
    expect(ext?.qualityReport.needsReview).toBe(false);

    const { rows: dbFragments } = await sql().query<{ text: string }>(
      "SELECT text FROM sources.fragment WHERE extraction_id = $1",
      [ext?.id],
    );
    const allFragmentText = dbFragments.map((r) => r.text).join("\n");
    for (const forbidden of [
      "Wrong English",
      "Erroneous machine translation",
      "99.0",
      "English",
      "Coordinador Ficticio UAM",
      "paginas-blancas",
      "coord.ficticio@uam.test",
      "555 66 77",
      "Profesora Oculta Listado",
    ]) {
      expect(allFragmentText).not.toContain(forbidden);
      expect(JSON.stringify(ext?.extractedFields)).not.toContain(forbidden);
    }

    // 3. Robots disallow via worker: does not store capture or enqueue extraction.
    const blockedSrc = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/doa/consultaPublica/blocked?_codAsignatura=90001`,
      kind: "html",
      connector: UAM_CONNECTOR_ID,
      minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
      allowPrivateAddresses: true,
    });
    await enqueue(sourceFetchJob, { sourceId: blockedSrc.id });
    expect(await drain(workerHandlers)).toEqual({ completed: 1, failed: 0 });
    expect((await getSourceById(blockedSrc.id))?.robotsStatus).toBe(
      "disallowed",
    );
    expect(await listCapturesForSource(blockedSrc.id)).toHaveLength(0);

    // 4. TDM reservation via worker: records reserved capture with null fileKey and never extracts.
    const reservedSrc = await registerSource({
      institutionId: randomUUID(),
      url: `${serverUrl}/doa/consultaPublica/reserved-guide?_codAsignatura=90002`,
      kind: "html",
      connector: UAM_CONNECTOR_ID,
      minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
      allowPrivateAddresses: true,
    });
    await enqueue(sourceFetchJob, { sourceId: reservedSrc.id });
    expect(await drain(workerHandlers)).toEqual({ completed: 1, failed: 0 });
    expect((await getSourceById(reservedSrc.id))?.tdmReservation).toBe(
      "reserved",
    );
    const reservedCaptures = await listCapturesForSource(reservedSrc.id);
    expect(reservedCaptures).toHaveLength(1);
    expect(reservedCaptures[0]).toMatchObject({
      status: "reserved",
      fileKey: null,
    });

    // 5. All UAM waits honored the 5-second floor (FU-02).
    expect(
      clock.waited.every((ms) => ms >= UAM_MIN_INTERVAL_SECONDS * 1_000),
    ).toBe(true);
  });
});
