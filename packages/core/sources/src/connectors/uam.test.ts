import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractDocument } from "../extraction/extractor.ts";
import { computeFingerprints } from "../normalizer.ts";
import { HostRateLimiter } from "../rate-limiter.ts";
import { DEFAULT_USER_AGENT, RobotsCache } from "../robots.ts";
import {
  buildUamGuideUrl,
  buildUamListingUrl,
  discoverUamGuides,
  parseUamGuideUrl,
  parseUamListingHtml,
  toSigmaAcademicYear,
  UAM_CONNECTOR_ID,
  UAM_MIN_INTERVAL_SECONDS,
  UAM_NORMALIZER_VERSION,
  uamExtractionProfile,
  uamHtmlNormalizer,
} from "./uam.ts";

function buildFictitiousUamGuideHtml(
  options: { englishTabNoise?: string; coordinatorName?: string } = {},
): Uint8Array {
  const englishNoise =
    options.englishTabNoise ??
    "This is a non-sworn machine translation and may contain errors.";
  const coordinatorName =
    options.coordinatorName ?? "Dra. Coordinadora Ficticia UAM";

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-1">
  <meta name="author" content="Prof. Metadato Ficticio UAM">
  <title>Guía Docente Ficticia SIGMA</title>
</head>
<body>
  <div id="tab-en" data-lang="en">
    <p>${englishNoise}</p>
    <h1>Machine Learning Fictitious Wrong English Tab</h1>
    <dl>
      <dt>1.0. Code</dt><dd>99999</dd>
      <dt>1.5. Semester</dt><dd>First (wrong)</dd>
      <dt>1.6. Number of ECTS credits</dt><dd>99.0</dd>
      <dt>1.7. Language of instruction</dt><dd>English</dd>
    </dl>
    <h2>1.12. Learning outcomes</h2>
    <p>Wrong English machine translation outcomes.</p>
    <h2>1.13. Contents</h2>
    <p>Wrong English machine translation contents.</p>
  </div>

  <div id="tab-es" data-lang="es">
    <h1 class="titulo-asignatura">Aprendizaje Automático Ficticio</h1>
    <table>
      <tr><th>Código</th><td>20077</td></tr>
      <tr><th>1.1. Materia</th><td>Ciencia de Datos</td></tr>
      <tr><th>1.4. Curso</th><td>3</td></tr>
      <tr><th>1.5. Semestre</th><td>Segundo semestre</td></tr>
      <tr><th>1.6. Número de créditos ECTS</th><td>6.0</td></tr>
      <tr><th>1.7. Idioma</th><td>Español</td></tr>
    </table>

    <h2>1.11. Coordinador/a de la asignatura</h2>
    <p>${coordinatorName} - <a href="https://autoservicio.uam.es/paginas-blancas/ficha?id=999">https://autoservicio.uam.es/paginas-blancas/ficha?id=999</a></p>
    <p>Correo: coordinacion.ficticia@uam.test · Tel.: +34 91 555 77 88</p>

    <h2>1.12. Competencias y resultados de aprendizaje</h2>
    <p>Diseñar, entrenar y validar modelos supervisados y no supervisados con rigor estadístico.</p>

    <h2>1.13. Contenidos</h2>
    <p>Tema 1: Regresión, clasificación y regularización.</p>
    <p>Tema 2: Árboles de decisión, ensembles y evaluación sin fuga de datos. Consultas: ayuda.ficticia@uam.test (https://autoservicio.uam.es/paginas-blancas/docente-ficticio).</p>
  </div>
</body>
</html>`;

  return new Uint8Array(Buffer.from(html, "latin1"));
}

describe("UAM SIGMA HTML connector parsers, normalizer and extraction profile (I1-09, FU-02)", () => {
  it("builds and parses canonical listing and guide URLs and normalizes academic years", () => {
    expect(toSigmaAcademicYear("2026-27")).toBe("2026");
    expect(toSigmaAcademicYear("2026")).toBe("2026");

    const listingUrl = buildUamListingUrl({
      baseUrl: "https://secretaria-virtual.uam.es/doa/consultaPublica/",
      academicYear: "2026-27",
      centreCode: "350",
      planCode: "771",
    });
    expect(listingUrl).toBe(
      "https://secretaria-virtual.uam.es/doa/consultaPublica/look[conpub]BuscarPubGuiaDocAs?entradaPublica=true&idiomaPais=es.ES&_anoAcademico=2026&_centro=350&_planEstudio=771",
    );

    const guideUrl = buildUamGuideUrl({
      baseUrl: "https://secretaria-virtual.uam.es/doa/consultaPublica",
      formFields: {
        _codigoPlan: "771",
        _codAsignatura: "20077",
        _anoAcademico: "2026",
        _docentes: "Prof. Debe Eliminarse",
      },
    });
    expect(guideUrl).not.toContain("Debe");
    expect(guideUrl).not.toContain("_docentes");

    const parsed = parseUamGuideUrl(guideUrl);
    expect(parsed).toEqual({
      endpointUrl:
        "https://secretaria-virtual.uam.es/doa/consultaPublica/look[conpub]MostrarPubGuiaDocAs",
      formFields: {
        _anoAcademico: "2026",
        _codAsignatura: "20077",
        _codigoPlan: "771",
      },
    });
  });

  it("strips the teachers column completely from the UAM listing HTML before reading rows (FU-02, D18)", () => {
    const listingHtml = `<!DOCTYPE html>
    <html><head><meta charset="ISO-8859-1"></head><body>
      <form name="formu_Edi" action="look[conpub]MostrarPubGuiaDocAs" method="post">
        <input type="hidden" name="_anoAcademico" value="2026" />
        <input type="hidden" name="_centroDesc" value="Escuela Politécnica Superior" />
        <input type="hidden" name="_estudioDesc" value="Grado en Ciencia e Ingeniería de Datos" />
        <input type="hidden" name="_codigoPlan" value="771" />
      </form>
      <table>
        <thead>
          <tr>
            <th>Curso</th>
            <th>Código</th>
            <th>Asignatura</th>
            <th>Créditos</th>
            <th>Semestre</th>
            <th>Grupos</th>
            <th>Docentes</th>
            <th>Idioma</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>3</td>
            <td>20077</td>
            <td>
              Aprendizaje Automático Ficticio
              <form name="formu_Edi" action="look[conpub]MostrarPubGuiaDocAs" method="post">
                <input type="hidden" name="_codAsignatura" value="20077" />
                <input type="hidden" name="_numGrupos" value="2" />
                <input type="hidden" name="_codigoCurso" value="3" />
                <input type="hidden" name="_docentesLista" value="Prof. Oculto Ficticio" />
              </form>
            </td>
            <td>6.0</td>
            <td>2</td>
            <td>2311, 2312</td>
            <td>Prof. Docente Listado Uno; Dra. Docente Listado Dos</td>
            <td>Español</td>
          </tr>
          <tr>
            <td>2</td>
            <td>20042</td>
            <td>Estadística Aplicada Ficticia</td>
            <td>6.0</td>
            <td>1</td>
            <td>2211</td>
            <td>Prof. Docente Listado Tres</td>
            <td>Español</td>
          </tr>
        </tbody>
      </table>
    </body></html>`;

    const parsed = parseUamListingHtml(listingHtml, {
      baseUrl: "https://secretaria-virtual.uam.es/doa/consultaPublica",
      academicYear: "2026",
      planCode: "771",
    });

    expect(parsed.droppedTeacherCells).toBe(2);
    expect(parsed.guides).toHaveLength(2);
    expect(parsed.guides[0]).toMatchObject({
      code: "20077",
      title: "Aprendizaje Automático Ficticio",
      courseYear: "3",
      credits: "6.0",
      period: "2",
      language: "Español",
      formFields: {
        _anoAcademico: "2026",
        _centroDesc: "Escuela Politécnica Superior",
        _codAsignatura: "20077",
        _codigoCurso: "3",
        _codigoPlan: "771",
        _estudioDesc: "Grado en Ciencia e Ingeniería de Datos",
        _numGrupos: "2",
      },
    });
    expect(parsed.guides[1]).toMatchObject({
      code: "20042",
      title: "Estadística Aplicada Ficticia",
      courseYear: "2",
      credits: "6.0",
      period: "1",
      language: "Español",
    });

    const serialized = JSON.stringify(parsed.guides);
    for (const forbidden of [
      "Docente Listado Uno",
      "Docente Listado Dos",
      "Docente Listado Tres",
      "Oculto Ficticio",
      "_docentesLista",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it("parses live-shaped UAM SIGMA shared-form listing with 'Grupos de la asignatura e idioma' header and suffixed hidden inputs (FU-02)", () => {
    const liveShapedHtml = `<!DOCTYPE html>
    <html><head><meta charset="ISO-8859-1"></head><body>
      <form name="formu_Edi" action="look[conpub]MostrarPubGuiaDocAs" method="post">
        <input type="hidden" name="_anoAcademico" value="2026" />
      </form>
      <input type="hidden" id="_numGrupos19958" value="1" />
      <input type="hidden" id="_centroDesc19958" value="Escuela Politécnica Superior" />
      <input type="hidden" id="_estudioDesc19958" value="Grado en Ciencia e Ingeniería de Datos" />
      <input type="hidden" id="_codigoPlan19958" value="771" />
      <input type="hidden" id="_codigoCurso19958" value="4" />
      <table>
        <thead>
          <tr>
            <th>Curso</th>
            <th>Centro</th>
            <th>Código Asignatura</th>
            <th>Asignatura</th>
            <th>Créditos</th>
            <th>Periodo</th>
            <th>Grupos de la asignatura e idioma</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>4</td>
            <td>EPS</td>
            <td>19958</td>
            <td><a href="javascript:lanzarUrl('look[conpub]MostrarPubGuiaDocAs','2026','19958')">CIBERSEGURIDAD FICTICIA</a></td>
            <td>6.0</td>
            <td>Segundo semestre</td>
            <td>Grupo 411 · Español</td>
          </tr>
        </tbody>
      </table>
    </body></html>`;

    const parsed = parseUamListingHtml(liveShapedHtml, {
      baseUrl: "https://secretaria-virtual.uam.es/doa/consultaPublica",
      academicYear: "2026",
      planCode: "771",
    });

    expect(parsed.guides).toHaveLength(1);
    expect(parsed.guides[0]).toMatchObject({
      code: "19958",
      title: "CIBERSEGURIDAD FICTICIA",
      courseYear: "4",
      credits: "6.0",
      period: "Segundo semestre",
      formFields: {
        _anoAcademico: "2026",
        _centroDesc: "Escuela Politécnica Superior",
        _codAsignatura: "19958",
        _codigoCurso: "4",
        _codigoPlan: "771",
        _estudioDesc: "Grado en Ciencia e Ingeniería de Datos",
        _numGrupos: "1",
      },
    });
  });

  it("extracts ONLY the Spanish tab in ISO-8859-1, preserves 6.0 ECTS and strips 1.11 Coordinador/a and paginas-blancas (FU-02)", async () => {
    const bytes = buildFictitiousUamGuideHtml();
    const output = await extractDocument(
      { bytes, contentType: "text/html; charset=ISO-8859-1" },
      uamExtractionProfile,
    );

    expect(output.profileId).toBe(UAM_CONNECTOR_ID);
    expect(output.fields.code).toBe("20077");
    expect(output.fields.title).toBe("Aprendizaje Automático Ficticio");
    expect(output.fields.credits).toEqual({
      value: "6.0",
      system: "ECTS",
      raw: "6.0",
    });
    expect(output.fields.period).toBe("Segundo semestre");
    expect(output.fields.languages).toEqual(["Español"]);
    expect(output.fields.learningOutcomes).toContain("rigor estadístico");
    expect(output.fields.contents).toContain("Regresión, clasificación");
    expect(output.qualityReport.needsReview).toBe(false);
    expect(output.qualityReport.missingFields).toEqual([]);
    expect(output.qualityReport.doubtfulFields).toEqual([]);

    const serialized = JSON.stringify({
      fields: output.fields,
      fragments: output.fragments,
      document: output.document,
    });
    for (const forbidden of [
      "Wrong English Tab",
      "Wrong English machine translation",
      "99999",
      "99.0",
      "English",
      "Metadato Ficticio UAM",
      "1.11. Coordinador",
      "Coordinadora Ficticia UAM",
      "paginas-blancas",
      "coordinacion.ficticia@uam.test",
      "ayuda.ficticia@uam.test",
      "555 77 88",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    expect(output.pii.breakdown.metadata).toBe(1);
    expect(output.pii.breakdown.sections).toBeGreaterThanOrEqual(1);
    expect(output.pii.breakdown.personalUrls).toBeGreaterThanOrEqual(1);
    expect(output.pii.breakdown.emails).toBeGreaterThanOrEqual(1);
  });

  it("also strips 1.11 Coordinador/a when rendered as a two-cell table row", async () => {
    const html = `<!DOCTYPE html><html><head><meta charset="ISO-8859-1"></head><body>
      <div id="tab-es">
        <h1>Bases de Datos Ficticias</h1>
        <table>
          <tr><td>Código</td><td>20088</td></tr>
          <tr><td>1.5. Semestre</td><td>Primer semestre</td></tr>
          <tr><td>1.6. Número de créditos ECTS</td><td>6.0</td></tr>
          <tr><td>1.7. Idioma</td><td>Español</td></tr>
          <tr><td>1.11. Coordinador/a</td><td>Dr. Coordinador En Tabla Ficticio</td></tr>
        </table>
        <h2>1.12. Competencias y resultados de aprendizaje</h2>
        <p>Modelar esquemas relacionales normalizados.</p>
        <h2>1.13. Contenidos</h2>
        <p>Álgebra relacional, SQL y control de concurrencia.</p>
      </div>
    </body></html>`;

    const output = await extractDocument(
      {
        bytes: new Uint8Array(Buffer.from(html, "latin1")),
        contentType: "text/html",
      },
      uamExtractionProfile,
    );

    expect(output.fields.code).toBe("20088");
    expect(output.fields.credits?.value).toBe("6.0");
    expect(JSON.stringify(output)).not.toContain(
      "Coordinador En Tabla Ficticio",
    );
  });

  it("normalizes only the Spanish PII-free text so English-tab or coordinator noise does not alter normalizedTextSha256 (AR-13)", async () => {
    const html1 = buildFictitiousUamGuideHtml({
      englishTabNoise: "Translation build v1",
      coordinatorName: "Dr. Uno Ficticio",
    });
    const html2 = buildFictitiousUamGuideHtml({
      englishTabNoise: "Translation build v2 (changed)",
      coordinatorName: "Dra. Dos Ficticia",
    });

    const fp1 = await computeFingerprints(
      {
        bytes: html1,
        contentType: "text/html; charset=ISO-8859-1",
        url: "https://secretaria-virtual.uam.es/doa/consultaPublica/look[conpub]MostrarPubGuiaDocAs",
      },
      uamHtmlNormalizer,
    );
    const fp2 = await computeFingerprints(
      {
        bytes: html2,
        contentType: "text/html; charset=ISO-8859-1",
        url: "https://secretaria-virtual.uam.es/doa/consultaPublica/look[conpub]MostrarPubGuiaDocAs",
      },
      uamHtmlNormalizer,
    );

    expect(fp1.fileSha256).not.toBe(fp2.fileSha256);
    expect(fp1.normalizedTextSha256).toBe(fp2.normalizedTextSha256);
    expect(fp1.normalizerVersion).toBe(UAM_NORMALIZER_VERSION);
  });

  it("extracts and normalizes live-shaped UAM SIGMA Bootstrap #pilles/#accordiones guides strictly from the Spanish tab (FU-02)", async () => {
    const buildLiveShapedSigmaHtml = (options: {
      englishNoise: string;
      coordinatorName: string;
    }) => {
      const html = `<!DOCTYPE html>
      <html lang="es">
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-1">
        <title>Guía Docente SIGMA Ficticia</title>
      </head>
      <body>
        <div id="content">
          <div id="pillen" class="tab-pane fade in ">
            <div id="accordionen" class="panel-group">
              <p>${options.englishNoise}</p>
              <h2>99999 - WRONG ENGLISH MACHINE TRANSLATION</h2>
              <div><h3>1.5. Semester</h3><p>Second semester (wrong)</p></div>
              <div><h3>1.6. Number of ECTS credits</h3><p>99.0</p></div>
              <div><h3>1.7. Language of instruction</h3><p>English</p></div>
              <div><h3>1.13. Course contents</h3><p>Wrong English contents.</p></div>
            </div>
          </div>
          <div id="pilles" class="tab-pane fade in active">
            <div id="accordiones" class="panel-group">
              <div><strong>Curso Académico:</strong> 2026/27</div>
              <h2>Guía Docente</h2>
              <h2><strong>20054 - ÁLGEBRA LINEAL FICTICIA</strong></h2>
              <div>
                <h3><strong>Información de la Guía Docente</strong></h3>
                <p><strong>Código - Nombre:</strong> 20054 - ÁLGEBRA LINEAL FICTICIA</p>
                <p><strong>Titulación:</strong> 771 - Graduado/a en Ciencia e Ingeniería de Datos</p>
              </div>
              <div><h3><strong>1. Detalles de la asignatura</strong></h3></div>
              <div><h3><strong>1.1. Materia</strong></h3><p>Matemáticas</p></div>
              <div><h3><strong>1.5. Semestre</strong></h3><p>Primer semestre</p></div>
              <div><h3><strong>1.6. Número de créditos ECTS</strong></h3><p>6.0</p></div>
              <div><h3><strong>1.7. Idioma</strong></h3><p>Español</p></div>
              <div>
                <h3><strong>1.11. Coordinador/a de la asignatura</strong></h3>
                <div><a href="https://autoservicio.uam.es/paginas-blancas/ver?id=42">${options.coordinatorName}</a></div>
              </div>
              <div><h3><strong>1.12. Competencias y resultados del aprendizaje</strong></h3></div>
              <div>
                <h3><strong>1.12.1. Competencias / Resultados del proceso de formación y aprendizaje</strong></h3>
                <p>CG1 - Resolver problemas matemáticos con rigor.</p>
              </div>
              <div>
                <h3><strong>1.12.2. Resultados de aprendizaje</strong></h3>
                <p>Aplicar espacios vectoriales y transformaciones lineales en ciencia de datos.</p>
              </div>
              <div>
                <h3><strong>1.12.4. El uso de tecnologías de Inteligencia Artificial Generativa (IAGen) en esta asignatura</strong></h3>
                <p>Política de uso de IAGen ficticia que no es un resultado de aprendizaje.</p>
              </div>
              <div>
                <h3><strong>1.13. Contenidos del programa</strong></h3>
                <p>Tema 1: Sistemas lineales, matrices y factorizaciones ortogonales.</p>
                <p>Tema 2: Autovalores, autovectores y descomposición en valores singulares.</p>
              </div>
            </div>
          </div>
        </div>
      </body>
      </html>`;
      return new Uint8Array(Buffer.from(html, "latin1"));
    };

    const bytes1 = buildLiveShapedSigmaHtml({
      englishNoise: "This is a non-sworn machine translation build A.",
      coordinatorName: "Prof. Coordinador Ficticio Uno",
    });
    const bytes2 = buildLiveShapedSigmaHtml({
      englishNoise: "This is a non-sworn machine translation build B.",
      coordinatorName: "Dra. Coordinadora Ficticia Dos",
    });

    const output = await extractDocument(
      { bytes: bytes1, contentType: "text/html; charset=ISO-8859-1" },
      uamExtractionProfile,
    );

    expect(output.fields.code).toBe("20054");
    expect(output.fields.title).toBe("ÁLGEBRA LINEAL FICTICIA");
    expect(output.fields.credits).toEqual({
      value: "6.0",
      system: "ECTS",
      raw: "6.0",
    });
    expect(output.fields.period).toBe("Primer semestre");
    expect(output.fields.languages).toEqual(["Español"]);
    expect(output.fields.learningOutcomes).toContain("CG1 - Resolver");
    expect(output.fields.learningOutcomes).toContain("espacios vectoriales");
    expect(output.fields.learningOutcomes).not.toContain("IAGen");
    expect(output.fields.contents).toContain("factorizaciones ortogonales");
    expect(output.qualityReport.needsReview).toBe(false);
    expect(output.qualityReport.missingFields).toEqual([]);
    expect(output.qualityReport.doubtfulFields).toEqual([]);
    expect(output.fragments.length).toBeGreaterThanOrEqual(7);

    const serialized = JSON.stringify({
      fields: output.fields,
      fragments: output.fragments,
      document: output.document,
    });
    for (const forbidden of [
      "WRONG ENGLISH",
      "99999",
      "99.0",
      "English",
      "non-sworn machine translation",
      "Coordinador Ficticio Uno",
      "paginas-blancas",
      "1.11",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    const fp1 = await computeFingerprints(
      {
        bytes: bytes1,
        contentType: "text/html; charset=ISO-8859-1",
        url: "https://secretaria-virtual.uam.es/doa/consultaPublica/look[conpub]MostrarPubGuiaDocAs",
      },
      uamHtmlNormalizer,
    );
    const fp2 = await computeFingerprints(
      {
        bytes: bytes2,
        contentType: "text/html; charset=ISO-8859-1",
        url: "https://secretaria-virtual.uam.es/doa/consultaPublica/look[conpub]MostrarPubGuiaDocAs",
      },
      uamHtmlNormalizer,
    );

    expect(fp1.fileSha256).not.toBe(fp2.fileSha256);
    expect(fp1.normalizedTextSha256).toBe(fp2.normalizedTextSha256);
    expect(fp1.normalizedTextSha256).not.toBe(fp1.fileSha256);
    expect(fp1.normalizerVersion).toBe(UAM_NORMALIZER_VERSION);
  });

  it("strips nested teacher sub-tables inside the live 'Grupos de la asignatura e Idioma' column (FU-02, D18)", () => {
    const html = `<!DOCTYPE html><html><head><meta charset="ISO-8859-1"></head><body>
      <form name="formu_Edi"><input type="hidden" name="_anoAcademico" value="2026" /></form>
      <input type="hidden" id="_numGrupos20054" value="711" />
      <input type="hidden" id="_centroDesc20054" value="350" />
      <input type="hidden" id="_estudioDesc20054" value="2061" />
      <input type="hidden" id="_codigoPlan20054" value="771" />
      <input type="hidden" id="_codigoCurso20054" value="1" />
      <table>
        <thead>
          <tr>
            <th>Curso</th>
            <th>Centro</th>
            <th>Código Asignatura</th>
            <th>Asignatura</th>
            <th>Créditos</th>
            <th>Periodo</th>
            <th>Grupos de la asignatura e Idioma</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>350</td>
            <td>20054</td>
            <td>ÁLGEBRA LINEAL FICTICIA</td>
            <td>6.0</td>
            <td>Primer semestre</td>
            <td>
              <table>
                <tr>
                  <td>711 - TEORÍA</td>
                  <td>Primer semestre</td>
                  <td>Prof. Docente Anidado Ficticio</td>
                  <td>Castellano</td>
                  <td></td>
                </tr>
              </table>
            </td>
          </tr>
        </tbody>
      </table>
    </body></html>`;

    const parsed = parseUamListingHtml(html, {
      baseUrl: "https://secretaria-virtual.uam.es/doa/consultaPublica",
      academicYear: "2026",
      planCode: "771",
    });

    expect(parsed.droppedTeacherCells).toBe(1);
    expect(parsed.guides).toHaveLength(1);
    expect(parsed.guides[0]).toMatchObject({
      code: "20054",
      title: "ÁLGEBRA LINEAL FICTICIA",
      credits: "6.0",
      period: "Primer semestre",
    });
    expect(JSON.stringify(parsed)).not.toContain("Docente Anidado Ficticio");
  });
});

describe("discoverUamGuides against a local simulated HTTP server (I1-09)", () => {
  type RouteHandler = (req: IncomingMessage, res: ServerResponse) => void;

  let baseUrl = "";
  let closeServer: () => Promise<void>;
  const routes = new Map<string, RouteHandler>();
  const requests: { url: string; userAgent: string | undefined }[] = [];

  beforeAll(async () => {
    const server = createServer((req, res) => {
      const reqUrl = req.url ?? "/";
      requests.push({ url: reqUrl, userAgent: req.headers["user-agent"] });
      const pathname = reqUrl.split("?", 1)[0] ?? "/";
      const handler = routes.get(reqUrl) ?? routes.get(pathname);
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
    baseUrl = `http://127.0.0.1:${addr.port}/doa/consultaPublica`;
    closeServer = () =>
      new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
  });

  afterAll(async () => {
    await closeServer();
  });

  function virtualClock() {
    let clock = 700_000;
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

  it("discovers UAM guides from ISO-8859-1 listing while discarding teachers and honoring 5s spacing", async () => {
    routes.clear();
    requests.length = 0;

    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(404);
      res.end();
    });
    routes.set(
      "/doa/consultaPublica/look[conpub]BuscarPubGuiaDocAs",
      (_req, res) => {
        res.writeHead(200, { "content-type": "text/html; charset=ISO-8859-1" });
        res.end(
          Buffer.from(
            `<!DOCTYPE html><html><head><meta charset="ISO-8859-1"></head><body>
            <table>
              <tr><th>Curso</th><th>Código</th><th>Asignatura</th><th>Créditos</th><th>Semestre</th><th>Docentes</th><th>Idioma</th></tr>
              <tr>
                <td>3</td><td>20077</td>
                <td>Aprendizaje Automático
                  <form name="formu_Edi"><input type="hidden" name="_codAsignatura" value="20077" /><input type="hidden" name="_anoAcademico" value="2026" /><input type="hidden" name="_codigoPlan" value="771" /></form>
                </td>
                <td>6.0</td><td>2</td><td>Dr. Profesor Ficticio Listado</td><td>Español</td>
              </tr>
            </table>
          </body></html>`,
            "latin1",
          ),
        );
      },
    );

    const { now, sleep, waited, rateLimiter, robotsCache } = virtualClock();
    const result = await discoverUamGuides({
      baseUrl,
      academicYear: "2026-27",
      centreCode: "350",
      planCode: "771",
      allowPrivateAddresses: true,
      rateLimiter,
      robotsCache,
      now,
      sleep,
    });

    expect(result.outcome).toBe("ok");
    expect(result.droppedTeacherCells).toBe(1);
    expect(result.guides).toHaveLength(1);
    expect(result.guides[0]).toMatchObject({
      code: "20077",
      title: "Aprendizaje Automático",
      credits: "6.0",
      language: "Español",
    });
    expect(JSON.stringify(result)).not.toContain("Profesor Ficticio Listado");
    expect(requests.every((r) => r.userAgent === DEFAULT_USER_AGENT)).toBe(
      true,
    );
    expect(waited.length).toBeGreaterThanOrEqual(1);
    expect(waited.every((ms) => ms >= UAM_MIN_INTERVAL_SECONDS * 1_000)).toBe(
      true,
    );
  });

  it("refuses listing HTML that declares a TDM meta reservation", async () => {
    routes.clear();
    requests.length = 0;

    routes.set("/robots.txt", (_req, res) => {
      res.writeHead(404);
      res.end();
    });
    routes.set(
      "/doa/consultaPublica/look[conpub]BuscarPubGuiaDocAs",
      (_req, res) => {
        res.writeHead(200, { "content-type": "text/html; charset=ISO-8859-1" });
        res.end(
          '<!DOCTYPE html><html><head><meta name="tdm-reservation" content="1"></head><body>Reserved</body></html>',
        );
      },
    );

    const { now, sleep, rateLimiter, robotsCache } = virtualClock();
    const result = await discoverUamGuides({
      baseUrl,
      academicYear: "2026",
      centreCode: "350",
      planCode: "771",
      allowPrivateAddresses: true,
      rateLimiter,
      robotsCache,
      now,
      sleep,
    });

    expect(result.outcome).toBe("reserved");
    expect(result.guides).toEqual([]);
  });
});
