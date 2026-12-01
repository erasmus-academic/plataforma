import { describe, expect, it } from "vitest";
import { parseExactCredits } from "./credits.ts";
import { createExtractionNormalizer, extractDocument } from "./extractor.ts";
import { scrubPiiText } from "./pii.ts";
import { buildSyntheticPdf } from "./test-pdf.ts";
import type { ConnectorExtractionProfile } from "./types.ts";

describe("parseExactCredits (I1-06)", () => {
  it("preserves exact decimal values without floating-point rounding", () => {
    expect(parseExactCredits("1,1", "ECTS")).toEqual({
      ok: true,
      credits: { value: "1.1", system: "ECTS", raw: "1,1" },
    });
    expect(parseExactCredits("4,35 ECTS")).toEqual({
      ok: true,
      credits: { value: "4.35", system: "ECTS", raw: "4,35 ECTS" },
    });
    expect(parseExactCredits("7.5 hp")).toEqual({
      ok: true,
      credits: { value: "7.5", system: "hp", raw: "7.5 hp" },
    });
    expect(parseExactCredits("5.0 / 5.00 CFU / ECTS")).toEqual({
      ok: true,
      credits: { value: "5.0", system: "CFU", raw: "5.0 / 5.00 CFU / ECTS" },
    });
    expect(parseExactCredits("6 credit points (180 hours)")).toEqual({
      ok: true,
      credits: {
        value: "6",
        system: "CP",
        raw: "6 credit points (180 hours)",
      },
    });
  });

  it("flags credit ranges and invalid values as doubtful", () => {
    expect(parseExactCredits("1-4")).toEqual({
      ok: false,
      reason: "credit_range",
    });
    expect(parseExactCredits("3 – 6 ECTS")).toEqual({
      ok: false,
      reason: "credit_range",
    });
    expect(parseExactCredits("2 to 5 hp")).toEqual({
      ok: false,
      reason: "credit_range",
    });
    expect(parseExactCredits("0 ECTS")).toEqual({
      ok: false,
      reason: "non_positive_credits",
    });
    expect(parseExactCredits("NA.")).toEqual({
      ok: false,
      reason: "unparseable_credits",
    });
  });
});

describe("scrubPiiText (I1-06)", () => {
  it("removes emails, phones and personal URLs without corrupting codes, dates or decimal credits", () => {
    const input = [
      "Course S02-CSC-1SO-00036-00 (code 054443) for 2026/27, published 2026-12-01.",
      "Credits: 4,35 ECTS and 1,1 hp.",
      "Write to fake.teacher@ficticia.test or mailto:other.staff@ficticia.test.",
      "Tel.: +34 91 555 12 34 / +46 (0)36 10 10 00 / 914 887 001.",
      "Profile: https://dir.ficticia.test/people/docente-42",
    ].join("\n");

    const result = scrubPiiText(input, {
      personalUrlPatterns: [/https?:\/\/dir\.ficticia\.test\/people\/\S+/i],
    });

    expect(result.text).toContain("S02-CSC-1SO-00036-00");
    expect(result.text).toContain("054443");
    expect(result.text).toContain("2026/27");
    expect(result.text).toContain("2026-12-01");
    expect(result.text).toContain("4,35 ECTS");
    expect(result.text).toContain("1,1 hp");
    expect(result.text).not.toContain("@");
    expect(result.text).not.toContain("555 12 34");
    expect(result.text).not.toContain("10 10 00");
    expect(result.text).not.toContain("914 887 001");
    expect(result.text).not.toContain("docente-42");

    expect(result.breakdown.emails).toBe(2);
    expect(result.breakdown.phones).toBe(3);
    expect(result.breakdown.personalUrls).toBe(1);
  });
});

describe("extractDocument with fictitious PDF syllabus (I1-06)", () => {
  const pdfProfile: ConnectorExtractionProfile = {
    profileId: "fictitious-numbered-pdf",
    version: "1.0.0",
    format: "pdf",
    excludeLinePatterns: [/^Fecha firma:.*Hash:/i],
    sectionHeadingPatterns: [/^[IVX]+\.\s*-\s*.+/],
    pii: {
      sectionHeadingPatterns: [/profesorado/i],
      inlineLabelPatterns: [/^Responsible lecturer$/i],
    },
    fields: {
      code: [{ labelPattern: /^C[oó]digo$/i }],
      title: [{ labelPattern: /^Nombre de la asignatura$/i }],
      credits: [
        {
          labelPattern: /^Cr[eé]ditos$/i,
          defaultCreditSystem: "ECTS",
        },
      ],
      period: [{ labelPattern: /^Periodo$/i }],
      languages: [{ labelPattern: /^Idioma$/i }],
      learningOutcomes: [
        { sectionHeadingPattern: /resultados de aprendizaje/i },
      ],
      contents: [{ sectionHeadingPattern: /contenidos/i }],
    },
  };

  const makePdf = (signatureSuffix: string) =>
    buildSyntheticPdf({
      author: "Dr. Autor Metadato Ficticio",
      title: "Guía Ficticia",
      pages: [
        [
          "I.-Identificación de la Asignatura",
          "Código: FICT-401",
          "Nombre de la asignatura: Sistemas Distribuidos Ficticios",
          "Créditos: 4,35 ECTS",
          "Periodo: Primer cuatrimestre",
          "Idioma: Español / Inglés",
          "Responsible lecturer: Dr. Docente Inline Ficticio",
          "II.-Resultados de aprendizaje",
          "Diseñar servicios tolerantes a fallos y verificar propiedades de consistencia.",
          `Fecha firma: 2026-12-01 12:00:0${signatureSuffix} | Hash: abc${signatureSuffix}`,
        ],
        [
          "III.-Contenidos",
          "Tema 1: Consenso distribuido y replicación.",
          "Tema 2: Tolerancia a particiones. Consultas en soporte.ficticio@ficticia.test o +34 91 555 88 99.",
          "IV.-Profesorado",
          "Prof. Nombre Inventado Uno - uno@ficticia.test - Tel: 915 550 001",
          "Dra. Nombre Inventado Dos - dos@ficticia.test - Despacho 204",
          `Fecha firma: 2026-12-01 12:00:0${signatureSuffix} | Hash: def${signatureSuffix}`,
        ],
      ],
    });

  it("extracts exact credits 4.35, strips all faculty PII and records page locators deterministically", async () => {
    const bytes = makePdf("1");
    const first = await extractDocument(
      { bytes, contentType: "application/pdf" },
      pdfProfile,
    );
    const second = await extractDocument(
      { bytes, contentType: "application/pdf" },
      pdfProfile,
    );

    // 100% deterministic across runs.
    expect(second).toEqual(first);

    expect(first.fields.code).toBe("FICT-401");
    expect(first.fields.title).toBe("Sistemas Distribuidos Ficticios");
    expect(first.fields.credits).toEqual({
      value: "4.35",
      system: "ECTS",
      raw: "4,35 ECTS",
    });
    expect(first.fields.period).toBe("Primer cuatrimestre");
    expect(first.fields.languages).toEqual(["Español", "Inglés"]);
    expect(first.fields.learningOutcomes).toContain("tolerantes a fallos");
    expect(first.fields.contents).toContain("Consenso distribuido");
    expect(first.qualityReport.needsReview).toBe(false);
    expect(first.qualityReport.missingFields).toEqual([]);
    expect(first.qualityReport.doubtfulFields).toEqual([]);

    // Zero PII and zero dynamic signature footer in any field or fragment.
    const serialized = JSON.stringify({
      fields: first.fields,
      fragments: first.fragments,
      document: first.document,
    });
    for (const forbidden of [
      "Autor Metadato Ficticio",
      "Docente Inline Ficticio",
      "Nombre Inventado Uno",
      "Nombre Inventado Dos",
      "@ficticia.test",
      "555 88 99",
      "550 001",
      "Fecha firma",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    // PII removal counts are accurately recorded.
    expect(first.pii.breakdown.metadata).toBe(1);
    expect(first.pii.breakdown.sections).toBe(1);
    expect(first.pii.breakdown.inlineZones).toBe(1);
    expect(first.pii.breakdown.emails).toBe(1);
    expect(first.pii.breakdown.phones).toBe(1);
    expect(first.pii.totalRemoved).toBe(5);

    // Fragments carry exact 1-based page numbers and non-negative offsets.
    const contentsFrag = first.fragments.find((f) => f.field === "contents");
    const creditsFrag = first.fragments.find((f) => f.field === "credits");
    expect(creditsFrag?.locator.page).toBe(1);
    expect(contentsFrag?.locator.page).toBe(2);
    expect(contentsFrag?.locator.section).toBe("III.-Contenidos");
    expect(contentsFrag?.locator.startOffset).toBeGreaterThanOrEqual(0);
    expect(contentsFrag?.locator.endOffset).toBeGreaterThan(
      contentsFrag?.locator.startOffset ?? 0,
    );
  });

  it("produces identical normalized text across PDFs differing only in per-download signature footers (AR-13)", async () => {
    const normalizer = createExtractionNormalizer(pdfProfile);
    const norm1 = await normalizer.normalize({
      url: "https://ficticia.test/guide.pdf",
      bytes: makePdf("1"),
      contentType: "application/pdf",
    });
    const norm2 = await normalizer.normalize({
      url: "https://ficticia.test/guide.pdf",
      bytes: makePdf("2"),
      contentType: "application/pdf",
    });
    expect(norm1).toBe(norm2);
    expect(norm1).not.toContain("Fecha firma");
    expect(norm1).not.toContain("Nombre Inventado");
  });
});

describe("extractDocument with fictitious ISO-8859-1 HTML syllabus (I1-06)", () => {
  const htmlProfile: ConnectorExtractionProfile = {
    profileId: "fictitious-tabbed-html",
    version: "1.0.0",
    format: "html",
    defaultEncoding: "iso-8859-1",
    rootSelector: "#tab-es",
    excludeSelectors: ["nav.breadcrumb", "footer.print-date"],
    pii: {
      sectionSelectors: [".staff-card", "#schedule-table"],
      sectionHeadingPatterns: [/coordinador/i],
      tableColumnPatterns: [/docente/i],
      inlineLabelPatterns: [/^Lecturer$/i],
      personalUrlPatterns: [/https?:\/\/directorio\.ficticia\.test\/p\/\S+/i],
    },
    fields: {
      code: [{ labelPattern: /^1\.1\s+C[oó]digo$/i }],
      title: [{ selector: "h1.course-title" }],
      credits: [
        {
          labelPattern: /^1\.6\s+N[uú]mero de cr[eé]ditos ECTS$/i,
          defaultCreditSystem: "ECTS",
        },
      ],
      period: [{ labelPattern: /^1\.5\s+Cuatrimestre$/i }],
      languages: [{ labelPattern: /^1\.7\s+Idioma$/i }],
      learningOutcomes: [{ sectionHeadingPattern: /^1\.12\s+Resultados/i }],
      contents: [{ sectionHeadingPattern: /^1\.13\s+Contenidos/i }],
    },
  };

  const htmlString = `<!DOCTYPE html>
<html>
<head>
  <meta charset="ISO-8859-1">
  <meta name="author" content="Autor HTML Ficticio">
</head>
<body>
  <div id="tab-en">
    <h1 class="course-title">Wrong English Tab Title</h1>
    <p>1.6 Número de créditos ECTS: 99</p>
  </div>
  <div id="tab-es">
    <nav class="breadcrumb">Inicio > Grado</nav>
    <h1 class="course-title">Programación Declarativa Ficticia</h1>
    <dl>
      <dt>1.1 Código</dt><dd>18777</dd>
      <dt>1.5 Cuatrimestre</dt><dd>Segundo</dd>
      <dt>1.6 Número de créditos ECTS</dt><dd>1,1</dd>
      <dt>1.7 Idioma</dt><dd>Español</dd>
    </dl>
    <div class="staff-card">
      <p>Prof. Tarjeta Ficticia (tarjeta@ficticia.test, +34 91 555 00 11)</p>
    </div>
    <h2>1.11 Coordinador/a</h2>
    <p>Dra. Coordinadora Ficticia - https://directorio.ficticia.test/p/coord1</p>
    <h2>1.12 Resultados de aprendizaje</h2>
    <p>Aplicar recursión estructural y tipos algebraicos.</p>
    <p>Lecturer: Dr. Inline Html Ficticio</p>
    <h2>1.13 Contenidos</h2>
    <p>Bloque 1: Funciones puras e inmutabilidad. Dudas: dudas@ficticia.test.</p>
    <table>
      <thead><tr><th>Tema</th><th>Docente</th><th>Horas</th></tr></thead>
      <tbody>
        <tr><td>Polimorfismo</td><td>Prof. Columna Ficticia</td><td>10</td></tr>
      </tbody>
    </table>
    <div id="schedule-table"><p>Lunes 10:00 - Prof. Horario Ficticio</p></div>
    <footer class="print-date">Impreso el 01/12/2026</footer>
  </div>
</body>
</html>`;

  it("decodes ISO-8859-1, scopes to the Spanish tab, preserves 1.1 ECTS and strips all PII layers", async () => {
    const bytes = new Uint8Array(Buffer.from(htmlString, "latin1"));
    const first = await extractDocument(
      { bytes, contentType: "text/html" },
      htmlProfile,
    );
    const second = await extractDocument(
      { bytes, contentType: "text/html" },
      htmlProfile,
    );

    expect(second).toEqual(first);
    expect(first.fields.code).toBe("18777");
    expect(first.fields.title).toBe("Programación Declarativa Ficticia");
    expect(first.fields.credits).toEqual({
      value: "1.1",
      system: "ECTS",
      raw: "1,1",
    });
    expect(first.fields.period).toBe("Segundo");
    expect(first.fields.languages).toEqual(["Español"]);
    expect(first.fields.learningOutcomes).toContain("recursión estructural");
    expect(first.fields.contents).toContain("Polimorfismo");
    expect(first.qualityReport.needsReview).toBe(false);

    const serialized = JSON.stringify({
      fields: first.fields,
      fragments: first.fragments,
      document: first.document,
    });
    for (const forbidden of [
      "Wrong English Tab Title",
      "Autor HTML Ficticio",
      "Tarjeta Ficticia",
      "Coordinadora Ficticia",
      "Inline Html Ficticio",
      "Columna Ficticia",
      "Horario Ficticio",
      "@ficticia.test",
      "555 00 11",
      "directorio.ficticia.test",
      "Impreso el",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    expect(first.pii.breakdown.metadata).toBe(1);
    expect(first.pii.breakdown.sections).toBe(3); // 2 selectors + 1 heading
    expect(first.pii.breakdown.tableColumns).toBe(1);
    expect(first.pii.breakdown.inlineZones).toBe(1);
    expect(first.pii.breakdown.emails).toBe(1);
    expect(first.pii.totalRemoved).toBe(7);

    for (const frag of first.fragments) {
      expect(frag.locator.page).toBeNull();
      expect(frag.locator.startOffset).toBeGreaterThanOrEqual(0);
      expect(frag.locator.endOffset).toBeGreaterThan(frag.locator.startOffset);
    }
  });
});

describe("quality report flags incomplete or doubtful guides for review (I1-06)", () => {
  const profile: ConnectorExtractionProfile = {
    profileId: "fictitious-quality-html",
    version: "1.0.0",
    format: "html",
    fields: {
      code: [{ labelPattern: /^Code$/i }],
      title: [{ selector: "h1" }],
      credits: [{ labelPattern: /^Credits$/i, defaultCreditSystem: "ECTS" }],
      contents: [{ sectionHeadingPattern: /^Description$/i }],
      learningOutcomes: [{ sectionHeadingPattern: /^Outcomes$/i }],
    },
  };

  it("marks range credits and NA. descriptions as doubtful and sets needsReview = true", async () => {
    const html = `<html><body>
      <h1>Seminar in Fictitious Topics</h1>
      <p>Code: SEM-900</p>
      <p>Credits: 1-4 ECTS</p>
      <h2>Description</h2>
      <p>NA.</p>
    </body></html>`;

    const result = await extractDocument(
      {
        bytes: new TextEncoder().encode(html),
        contentType: "text/html; charset=utf-8",
      },
      profile,
    );

    expect(result.fields.code).toBe("SEM-900");
    expect(result.fields.title).toBe("Seminar in Fictitious Topics");
    expect(result.fields.credits).toBeNull();
    expect(result.fields.contents).toBeNull();
    expect(result.qualityReport.needsReview).toBe(true);
    expect(result.qualityReport.doubtfulFields).toEqual([
      { field: "credits", reason: "credit_range" },
      { field: "contents", reason: "placeholder" },
    ]);
    expect(result.qualityReport.reasons).toContain("missing:credits");
    expect(result.qualityReport.reasons).toContain(
      "doubtful:credits:credit_range",
    );
    expect(result.qualityReport.reasons).toContain("missing:contents");
    expect(result.qualityReport.reasons).toContain(
      "doubtful:contents:placeholder",
    );
  });
});
