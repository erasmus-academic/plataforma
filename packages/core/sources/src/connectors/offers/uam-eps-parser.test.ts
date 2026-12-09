import { describe, expect, it } from "vitest";
import { buildSyntheticXlsx } from "../../extraction/test-xlsx.ts";
import {
  normalizeAcademicYear,
  parseUamEpsOfferWorkbook,
  UAM_EPS_OFFER_CONNECTOR_ID,
} from "./uam-eps-parser.ts";

const STANDARD_HEADERS = {
  A: "Código",
  B: "Universidad",
  C: "Centro que figura en los acuerdos",
  D: "Área ISCED",
  E: "Meses\n(de cada plaza)",
  F: "Grado",
  G: "Máster",
  H: "Idioma docencia",
  I: "Certificado de idioma",
  J: "Solo año completo",
  K: "Observaciones específicas de la universidad",
};

describe("UAM EPS offer XLSX parser (FU-11, DOMINIO §5.3)", () => {
  it("normalizes consecutive academic years and rejects malformed ranges", () => {
    expect(normalizeAcademicYear("Convocatoria 2027/28")).toBe("2027-28");
    expect(normalizeAcademicYear("2027-28")).toBe("2027-28");
    expect(normalizeAcademicYear("Curso 2027/2028")).toBe("2027-28");
    expect(normalizeAcademicYear("2027/30")).toBeNull();
    expect(normalizeAcademicYear("Sin año")).toBeNull();
  });

  it("keeps offer rows with punctuation or irregular spacing in Erasmus codes", () => {
    const bytes = buildSyntheticXlsx({
      sheets: [
        {
          name: "GII",
          rows: [
            { rowNumber: 1, cells: { A: "Oferta de plazas 2027/28" } },
            { rowNumber: 2, cells: STANDARD_HEADERS },
            { rowNumber: 3, cells: { A: "Italia" } },
            {
              rowNumber: 4,
              cells: {
                A: "I L'INVENTO01",
                B: "Università Fittizia Uno",
                E: 5,
                F: 2,
                I: "B2**",
              },
            },
            {
              rowNumber: 5,
              cells: {
                A: "IFICCIONE02",
                B: "Università Fittizia Due",
                E: 10,
                F: 1,
              },
            },
            { rowNumber: 6, cells: { A: "Turquía" } },
            {
              rowNumber: 7,
              cells: {
                A: "TR FICTICIO 04",
                B: "Fictitious University",
                E: 5,
                F: 3,
              },
            },
            {
              rowNumber: 8,
              cells: {
                A: "RESUMEN01",
                B: "Fila de resumen con texto que termina en punto.",
              },
            },
            {
              rowNumber: 9,
              cells: {
                A: "**",
                B: "Consultar la ficha antes de solicitar la plaza.",
              },
            },
          ],
        },
      ],
    });

    const [sheet] = parseUamEpsOfferWorkbook(bytes).sheets;
    expect(sheet?.rows.map((row) => [row.erasmusCode, row.country])).toEqual([
      ["I L'INVENTO01", "Italia"],
      ["IFICCIONE02", "Italia"],
      ["TR FICTICIO 04", "Turquía"],
    ]);
    expect(sheet?.rows[1]?.fieldLocators.erasmusCode).toBe("GII!A5");
    expect(sheet?.footnotes.map((note) => note.locator.cell)).toEqual([
      "GII!A9",
    ]);
    expect(sheet?.rows[0]?.resolvedFootnotes).toEqual(sheet?.footnotes);
    expect(sheet?.warnings).toContainEqual(
      expect.objectContaining({ code: "unrecognized_row", cell: "GII!A8" }),
    );
  });

  it("only treats an explicit reference to a note as a footnote callout", () => {
    const bytes = buildSyntheticXlsx({
      sheets: [
        {
          name: "GCID",
          rows: [
            { rowNumber: 1, cells: { A: "Oferta de plazas 2027/28" } },
            { rowNumber: 2, cells: STANDARD_HEADERS },
            {
              rowNumber: 3,
              cells: {
                A: "N FICTICIO01",
                B: "Universidad Ficticia",
                I: "B2*",
                K: "Se exige una nota media mínima en el expediente.",
              },
            },
            {
              rowNumber: 4,
              cells: {
                A: "N FICTICIO02",
                B: "Universidad de Ejemplo",
                I: "Certificado B2 (nota 2)",
                K: "Las condiciones [nota 3] se completan con el certificado; véase nota 4 antes de solicitar.",
              },
            },
            { rowNumber: 5, cells: { A: "** Consultar el catálogo vigente." } },
            {
              rowNumber: 6,
              cells: { A: "(2) Solicitar el certificado correspondiente." },
            },
            {
              rowNumber: 7,
              cells: { A: "[3] Confirmar las condiciones con el destino." },
            },
            {
              rowNumber: 8,
              cells: { A: "(4) Comprobar la vigencia del documento." },
            },
          ],
        },
      ],
    });

    const [sheet] = parseUamEpsOfferWorkbook(bytes).sheets;
    expect(sheet?.rows[0]?.footnoteRefs).toEqual(["*"]);
    expect(sheet?.rows[0]?.resolvedFootnotes).toEqual([]);
    expect(sheet?.rows[1]?.languageCertificateFootnoteRefs).toEqual(["2"]);
    expect(sheet?.rows[1]?.resolvedFootnotes).toEqual([
      {
        marker: "2",
        text: "Solicitar el certificado correspondiente.",
        locator: { sheet: "GCID", cell: "GCID!A6" },
      },
      {
        marker: "3",
        text: "Confirmar las condiciones con el destino.",
        locator: { sheet: "GCID", cell: "GCID!A7" },
      },
      {
        marker: "4",
        text: "Comprobar la vigencia del documento.",
        locator: { sheet: "GCID", cell: "GCID!A8" },
      },
    ]);
    expect(
      sheet?.warnings.filter(
        (warning) => warning.code === "unresolved_footnote_ref",
      ),
    ).toEqual([expect.objectContaining({ cell: "GCID!I3" })]);
  });

  it("keeps grades out of footnote references even when matching notes exist", () => {
    const bytes = buildSyntheticXlsx({
      sheets: [
        {
          name: "GCID",
          rows: [
            { rowNumber: 1, cells: { A: "Oferta de plazas 2027/28" } },
            { rowNumber: 2, cells: STANDARD_HEADERS },
            {
              rowNumber: 3,
              cells: {
                A: "N FICTICIO01",
                B: "Universidad Ficticia",
                I: "Certificado B2 (nota 8/10)",
                K: "Consultar nota media del expediente e indicar si supera la nota 7,5.",
              },
            },
            {
              rowNumber: 4,
              cells: {
                A: "N FICTICIO02",
                B: "Universidad de Ejemplo",
                K: "Nota 8",
              },
            },
            {
              rowNumber: 5,
              cells: {
                A: "N FICTICIO03",
                B: "Universidad de Muestra",
                K: "Consultar nota 7,5, ver nota 8 sobre 10 y consultar nota 7 puntos antes de solicitar.",
              },
            },
            {
              rowNumber: 6,
              cells: { A: "(7) Consultar el catálogo vigente." },
            },
            { rowNumber: 7, cells: { A: "(8) Adjuntar el certificado." } },
            {
              rowNumber: 8,
              cells: { A: "Nota: Solicitar información adicional." },
            },
          ],
        },
      ],
    });

    const [sheet] = parseUamEpsOfferWorkbook(bytes).sheets;
    expect(sheet?.rows.map((row) => row.footnoteRefs)).toEqual([[], [], []]);
    expect(sheet?.rows.map((row) => row.resolvedFootnotes)).toEqual([
      [],
      [],
      [],
    ]);
  });

  it("parses GII, GITT, GIB and GCID with dynamic header rows (5, 4, 3, 6), country separators, explicit 0 vs empty null, full-year flag and footnotes", () => {
    const bytes = buildSyntheticXlsx({
      coreProperties: {
        creator: "Autor Ficticio EPS",
        lastModifiedBy: "Editora Ficticia EPS",
      },
      extraEntries: {
        "customXml/item1.xml": "<custom>interno</custom>",
        "xl/drawings/drawing1.xml": "<drawing/>",
      },
      sheets: [
        {
          name: "GII",
          rows: [
            {
              rowNumber: 4,
              cells: {
                A: "OFERTA DE PLAZAS - CONVOCATORIA ERASMUS+ ESTUDIOS 2027/28 · INGENIERÍA INFORMÁTICA",
              },
            },
            { rowNumber: 5, cells: STANDARD_HEADERS },
            { rowNumber: 6, cells: { A: "Alemania" } },
            {
              rowNumber: 7,
              cells: {
                A: "D FICTICIO01",
                B: "Technische Universität Ficticia",
                C: "Fakultät Informatik Ficticia",
                D: "610",
                E: 10,
                F: 2,
                G: 1,
                H: "Alemán/Inglés",
                I: "B2 Inglés",
                J: "No",
                K: "Plazas compartidas con grado.",
              },
            },
          ],
        },
        {
          name: "GITT",
          rows: [
            {
              rowNumber: 3,
              cells: {
                A: "OFERTA DE PLAZAS 2027/28 · TECNOLOGÍAS DE TELECOMUNICACIÓN",
              },
            },
            { rowNumber: 4, cells: STANDARD_HEADERS },
            { rowNumber: 5, cells: { A: "Francia" } },
            {
              rowNumber: 6,
              cells: {
                A: "F FICTICIO02",
                B: "Institut Fictif de Télécom",
                C: "Département Réseaux",
                D: "610",
                E: 5,
                F: 3,
                G: 0,
                H: "Francés/Inglés",
                I: "B1 Francés",
                J: null,
                K: null,
              },
            },
          ],
        },
        {
          name: "GIB",
          rows: [
            {
              rowNumber: 2,
              cells: {
                A: "OFERTA DE PLAZAS 2027/28 · INGENIERÍA BIOMÉDICA",
              },
            },
            { rowNumber: 3, cells: STANDARD_HEADERS },
            { rowNumber: 4, cells: { A: "Italia" } },
            {
              rowNumber: 5,
              cells: {
                A: "I FICTICIO03",
                B: "Università Fittizia del Nord",
                C: "Dipartimento Biomedico",
                D: "610",
                E: 9,
                F: 2,
                G: { emptyTag: true },
                H: "Italiano",
                I: "B1 Italiano",
                J: "Sí",
                K: "Solo curso anual.",
              },
            },
          ],
        },
        {
          name: "GCID",
          rows: [
            {
              rowNumber: 5,
              cells: {
                A: "OFERTA DE PLAZAS - CONVOCATORIA ERASMUS+ ESTUDIOS  2027/28\nCIENCIA E INGENIERÍA DE DATOS",
              },
            },
            { rowNumber: 6, cells: STANDARD_HEADERS },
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
                K: "BSc courses in English just in the autumn semester.",
                L: "Columna fuera de lista blanca",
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
                F: 2,
                G: 0,
                H: "Inglés",
                I: "B2 Inglés",
                J: "X",
                K: null,
              },
            },
            { rowNumber: 32, cells: { A: "República Checa" } },
            {
              rowNumber: 33,
              cells: {
                A: "CZ FICTICIO01",
                B: "Fictitious Brno Tech",
                C: null,
                D: "610",
                E: "4,5",
                F: 2,
                G: null,
                H: "Inglés",
                I: "B2*",
                J: "No",
                K: null,
              },
            },
            {
              rowNumber: 34,
              cells: {
                A: "(1) El certificado B2 debe presentarse antes de la nominación oficial.",
              },
            },
            {
              rowNumber: 35,
              cells: {
                A: "* Comprobar requisitos adicionales en la ficha de destino.",
              },
            },
          ],
        },
      ],
    });

    const parsed = parseUamEpsOfferWorkbook(bytes, {
      expectedAcademicYear: "2027-28",
    });

    expect(parsed.connectorId).toBe(UAM_EPS_OFFER_CONNECTOR_ID);
    expect(parsed.sheets.map((s) => s.sheetName)).toEqual([
      "GII",
      "GITT",
      "GIB",
      "GCID",
    ]);
    expect(parsed.sheets.map((s) => s.headerRowNumber)).toEqual([5, 4, 3, 6]);
    expect(parsed.academicYearsDetected).toEqual(["2027-28"]);
    expect(parsed.strippedPiiMetadataEntries).toEqual([
      "customXml/item1.xml",
      "docProps/core.xml",
      "xl/drawings/drawing1.xml",
    ]);
    expect(parsed.piiRemovedCount).toBe(3);

    const gcid = parsed.sheets.find((s) => s.sheetName === "GCID");
    expect(gcid).toBeDefined();
    expect(gcid?.academicYear).toBe("2027-28");
    expect(gcid?.academicYearLocator).toBe("GCID!A5");
    expect(gcid?.rows).toHaveLength(3);

    // Row 18: empty G18 -> null (unknown), footnote callout (1) resolved to A34.
    const row18 = gcid?.rows[0];
    expect(row18).toMatchObject({
      rowNumber: 18,
      country: "Hungría",
      erasmusCode: "HU FICTICIO12",
      partnerCentre: "Faculty of IT and Bionics",
      iscedArea: "610",
      monthsExact: "5",
      undergraduateSlots: 4,
      masterSlots: null,
      teachingLanguages: ["Inglés", "Húngaro"],
      languageCertificateRaw: "B2 Inglés (1)",
      languageCertificateFootnoteRefs: ["1"],
      fullYearOnly: null,
      observations: "BSc courses in English just in the autumn semester.",
    });
    expect(row18?.locator.range).toBe("GCID!A18:K18");
    expect(row18?.fieldLocators.undergraduateSlots).toBe("GCID!F18");
    expect(row18?.fieldLocators.masterSlots).toBeUndefined();
    expect(row18?.resolvedFootnotes).toEqual([
      {
        marker: "1",
        text: "El certificado B2 debe presentarse antes de la nominación oficial.",
        locator: { sheet: "GCID", cell: "GCID!A34" },
      },
    ]);

    // Row 26: explicit G26 = 0 preserved as 0 (NOT null), J26 = "X" -> fullYearOnly: true.
    const row26 = gcid?.rows[1];
    expect(row26).toMatchObject({
      rowNumber: 26,
      country: "Noruega",
      erasmusCode: "N FICTICIO01",
      monthsExact: "10",
      undergraduateSlots: 2,
      masterSlots: 0,
      fullYearOnly: true,
    });
    expect(row26?.fieldLocators.masterSlots).toBe("GCID!G26");

    // Row 33: C33 empty -> null, G33 empty -> null, E33 = "4,5" -> "4.5", J33 = "No" -> false, footnote "*" resolved to A35.
    const row33 = gcid?.rows[2];
    expect(row33).toMatchObject({
      rowNumber: 33,
      country: "República Checa",
      erasmusCode: "CZ FICTICIO01",
      partnerCentre: null,
      monthsExact: "4.5",
      undergraduateSlots: 2,
      masterSlots: null,
      fullYearOnly: false,
      languageCertificateFootnoteRefs: ["*"],
    });
    expect(row33?.resolvedFootnotes).toEqual([
      {
        marker: "*",
        text: "Comprobar requisitos adicionales en la ficha de destino.",
        locator: { sheet: "GCID", cell: "GCID!A35" },
      },
    ]);

    // Footnote references in column I are flagged so curators inspect notes before curating requirements.
    expect(
      gcid?.warnings.some(
        (w) => w.code === "language_certificate_footnote_ref",
      ),
    ).toBe(true);
    expect(
      gcid?.warnings.some((w) => w.code === "unresolved_footnote_ref"),
    ).toBe(false);

    // Stripped core.xml authors and out-of-whitelist column L never appear anywhere.
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain("Autor Ficticio EPS");
    expect(serialized).not.toContain("Editora Ficticia EPS");
    expect(serialized).not.toContain("Columna fuera de lista blanca");
  });

  it("flags academic year mismatches, unresolved footnote references, ambiguous cells and scrubs inline PII in column K and notes", () => {
    const bytes = buildSyntheticXlsx({
      sheets: [
        {
          name: "GCID",
          rows: [
            {
              rowNumber: 2,
              cells: { A: "OFERTA DE PLAZAS CONVOCATORIA 2026/27" },
            },
            { rowNumber: 3, cells: STANDARD_HEADERS },
            {
              rowNumber: 4,
              cells: {
                A: "PL FICTICIO02",
                B: "Fictitious Krakow Tech",
                C: "Faculty of Computer Science",
                D: "610",
                E: "5 / 10",
                F: "1-2",
                G: 0,
                H: "Inglés",
                I: "B2 Inglés (9)",
                J: "Según convenio",
                K: "Consultas en movilidad.ficticia@uam.test o tel. +34 91 555 22 33.",
              },
            },
            {
              rowNumber: 5,
              cells: {
                A: "Nota: escribir a contacto.nota@uam.test para dudas.",
              },
            },
          ],
        },
      ],
    });

    const parsed = parseUamEpsOfferWorkbook(bytes, {
      expectedAcademicYear: "2027-28",
    });

    expect(parsed.needsReview).toBe(true);
    const warningCodes = new Set(parsed.warnings.map((w) => w.code));
    expect(warningCodes.has("academic_year_mismatch")).toBe(true);
    expect(warningCodes.has("ambiguous_months_value")).toBe(true);
    expect(warningCodes.has("ambiguous_slots_value")).toBe(true);
    expect(warningCodes.has("ambiguous_full_year_only")).toBe(true);
    expect(warningCodes.has("unresolved_footnote_ref")).toBe(true);
    expect(warningCodes.has("pii_scrubbed_in_cell")).toBe(true);

    const row = parsed.sheets[0]?.rows[0];
    expect(row?.monthsExact).toBeNull();
    expect(row?.monthsRaw).toBe("5 / 10");
    expect(row?.undergraduateSlots).toBeNull();
    expect(row?.masterSlots).toBe(0);
    expect(row?.fullYearOnly).toBeNull();
    expect(row?.observations).not.toContain("movilidad.ficticia@uam.test");
    expect(row?.observations).not.toContain("91 555 22 33");

    expect(parsed.sheets[0]?.footnotes[0]?.text).not.toContain(
      "contacto.nota@uam.test",
    );
    expect(parsed.piiRemovedCount).toBeGreaterThanOrEqual(3);
  });
});
