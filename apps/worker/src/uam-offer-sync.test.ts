import {
  UAM_EPS_OFFER_CONNECTOR_ID,
  UAM_EPS_OFFER_LEGAL_NOTICE_URL,
  UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
  uamEpsOfferConnector,
} from "@ea/sources";
import { describe, expect, it } from "vitest";
import { buildSyntheticXlsx } from "../../../packages/core/sources/src/extraction/test-xlsx.ts";
import {
  buildOfferCurationRows,
  checkUamOfferSourcePolicy,
  detectOfferFragmentPiiLeaks,
  EXPECTED_UAM_OFFER_EXTRACTOR_VERSION,
  parseUamOfferSyncTarget,
  renderUamOfferCurationDossierMarkdown,
  type UamOfferVerificationManifest,
  validateOfferSyncDatabaseUrl,
} from "./uam-offer-sync.ts";

describe("parseUamOfferSyncTarget (FU-11)", () => {
  it("accepts minimal valid GCID 2027-28 target with conservative defaults", () => {
    const parsed = parseUamOfferSyncTarget({
      connector: UAM_EPS_OFFER_CONNECTOR_ID,
      academicYear: "2027-28",
    });
    expect(parsed).toEqual({
      connector: "uam-eps-offer-xlsx",
      academicYear: "2027-28",
      sheetName: "GCID",
      institutionId: undefined,
      expectedRowCount: undefined,
      retryFailed: true,
      retryUnavailable: false,
      revalidateConditional: true,
    });
  });

  it("accepts explicit allowlisted sheet, UUID, row count and flags", () => {
    const parsed = parseUamOfferSyncTarget({
      connector: UAM_EPS_OFFER_CONNECTOR_ID,
      academicYear: "2027-28",
      sheetName: "gcid",
      institutionId: "72AC2CB6-E818-4D8C-A442-1852F95EB13B",
      expectedRowCount: 16,
      retryFailed: true,
      retryUnavailable: true,
      revalidateConditional: false,
    });
    expect(parsed).toEqual({
      connector: "uam-eps-offer-xlsx",
      academicYear: "2027-28",
      sheetName: "GCID",
      institutionId: "72ac2cb6-e818-4d8c-a442-1852f95eb13b",
      expectedRowCount: 16,
      retryFailed: true,
      retryUnavailable: true,
      revalidateConditional: false,
    });
  });

  it("rejects arbitrary URLs, unknown keys, invalid sheets, invalid years and invalid retry combinations", () => {
    expect(() =>
      parseUamOfferSyncTarget({
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        academicYear: "2027-28",
        url: "https://example.invalid/offer.xlsx",
      }),
    ).toThrow(/Unsupported key/);

    expect(() =>
      parseUamOfferSyncTarget({
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        academicYear: "2027-29",
      }),
    ).toThrow(/Invalid academicYear/);

    expect(() =>
      parseUamOfferSyncTarget({
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        academicYear: "2027",
      }),
    ).toThrow(/Invalid academicYear/);

    expect(() =>
      parseUamOfferSyncTarget({
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        academicYear: "2027-28",
        sheetName: "OTHER",
      }),
    ).toThrow(/Unsupported sheetName/);

    expect(() =>
      parseUamOfferSyncTarget({
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        academicYear: "2027-28",
        institutionId: "not-a-uuid",
      }),
    ).toThrow(/valid UUID/);

    expect(() =>
      parseUamOfferSyncTarget({
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        academicYear: "2027-28",
        expectedRowCount: 0,
      }),
    ).toThrow(/expectedRowCount/);

    expect(() =>
      parseUamOfferSyncTarget({
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        academicYear: "2027-28",
        retryFailed: false,
        retryUnavailable: true,
      }),
    ).toThrow(/retryUnavailable requires retryFailed/);
  });
});

describe("validateOfferSyncDatabaseUrl", () => {
  it("enforces ea_app and sslmode=verify-full on remote connections", () => {
    expect(
      validateOfferSyncDatabaseUrl(
        "postgresql://ea_app:secret@pg.example.test:5432/erasmus?sslmode=verify-full",
        false,
      ),
    ).toEqual({
      mode: "pruebas_or_remote",
      host: "pg.example.test",
      port: "5432",
      database: "erasmus",
      sslmode: "verify-full",
    });

    expect(() =>
      validateOfferSyncDatabaseUrl(
        "postgresql://eaadmin:secret@pg.example.test:5432/erasmus?sslmode=verify-full",
        false,
      ),
    ).toThrow(/ea_app/);

    expect(() =>
      validateOfferSyncDatabaseUrl(
        "postgresql://ea_app:secret@pg.example.test:5432/erasmus?sslmode=require",
        false,
      ),
    ).toThrow(/verify-full/);

    expect(
      validateOfferSyncDatabaseUrl(
        "postgresql://ea_app:secret@127.0.0.1:55438/erasmus",
        true,
      ).mode,
    ).toBe("local_test");

    expect(() =>
      validateOfferSyncDatabaseUrl(
        "postgresql://ea_app:secret@pg.example.test:5432/erasmus?sslmode=verify-full",
        true,
      ),
    ).toThrow(/loopback/);
  });
});

describe("checkUamOfferSourcePolicy and detectOfferFragmentPiiLeaks", () => {
  const instId = "72ac2cb6-e818-4d8c-a442-1852f95eb13b";
  const validSource = {
    institutionId: instId,
    kind: "index",
    connector: UAM_EPS_OFFER_CONNECTOR_ID,
    status: "active",
    tdmReservation: "none",
    robotsStatus: "allowed",
    minIntervalSeconds: UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
    legalNoticeUrl: UAM_EPS_OFFER_LEGAL_NOTICE_URL,
  };

  it("validates compliant FU-11 source policy and rejects every violation", () => {
    expect(checkUamOfferSourcePolicy(validSource, instId)).toEqual({
      ok: true,
      issues: [],
    });

    expect(checkUamOfferSourcePolicy(null, instId).issues).toEqual([
      "source_missing",
    ]);

    expect(
      checkUamOfferSourcePolicy(
        {
          ...validSource,
          institutionId: "00000000-0000-4000-8000-000000000001",
          kind: "html",
          connector: "uam-sigma-html",
          status: "paused",
          tdmReservation: "reserved",
          robotsStatus: "disallowed",
          minIntervalSeconds: 2,
          legalNoticeUrl: "https://other.test/legal",
        },
        instId,
      ),
    ).toEqual({
      ok: false,
      issues: [
        "institution_mismatch",
        "kind_mismatch",
        "connector_mismatch",
        "status_paused",
        "tdm_reserved",
        "robots_disallowed",
        "min_interval_below_floor_2_lt_5",
        "legal_notice_url_mismatch",
      ],
    });
  });

  it("flags email, phone and paginas-blancas PII leaks in fragments", () => {
    expect(
      detectOfferFragmentPiiLeaks([
        {
          id: "f1",
          field: "section",
          text: "A: N BERGEN01 | B: UNIVERSITY OF BERGEN | C: Department of Informatics",
        },
      ]),
    ).toEqual([]);

    const leaks = detectOfferFragmentPiiLeaks([
      { id: "f2", field: "section", text: "Contacto: persona@uam.test" },
      { id: "f3", field: "section", text: "Tel: +34 910 000 111" },
      {
        id: "f4",
        field: "section",
        text: "https://autoservicio.uam.es/paginas-blancas/123",
      },
    ]);
    expect(leaks.map((l) => `${l.fragmentId}:${l.rule}`)).toEqual([
      "f2:email",
      "f3:labeled_phone",
      "f3:international_phone",
      "f4:uam_paginas_blancas",
    ]);
  });
});

describe("buildOfferCurationRows and dossier rendering", () => {
  it("preserves exact locators, explicit zero vs null, Bergen code match, Brno missing centre, and Eindhoven unresolved asterisk", () => {
    const bytes = buildSyntheticXlsx({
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
            { rowNumber: 21, cells: { A: "ITALIA" } },
            {
              rowNumber: 22,
              cells: {
                A: "I ROMA16",
                B: "UNIVERSITÀ DEGLI STUDI 'ROMA TRE'",
                C: { emptyTag: true },
                D: "610",
                E: 10,
                F: 2,
                G: { emptyTag: true },
                H: "Italiano",
                I: "Italiano B1 Recomendado",
                J: "X",
              },
            },
            { rowNumber: 25, cells: { A: "NORUEGA" } },
            {
              rowNumber: 26,
              cells: {
                A: "N BERGEN01",
                B: "UNIVERSITY OF BERGEN",
                C: "Department of Informatics",
                D: "610",
                E: 10,
                F: 2,
                G: 0,
                H: "Inglés",
                I: "Inglés B2**",
              },
            },
            { rowNumber: 28, cells: { A: "PAÍSES BAJOS" } },
            {
              rowNumber: 29,
              cells: {
                A: "NL EINDHOV17",
                B: "EINDHOVEN UNIVERSITY OF TECHNOLOGY",
                C: "Department of Mathematics and Computer Science",
                D: "610",
                E: 10,
                F: 1,
                G: { emptyTag: true },
                H: "Inglés",
                I: "C1*",
                K: "Certificados aceptados en web de destino",
              },
            },
            { rowNumber: 32, cells: { A: "REPÚBLICA CHECA" } },
            {
              rowNumber: 33,
              cells: {
                A: "CZ BRNO01",
                B: "UNIVERSIDAD TECNOLÓGICA DE BRNO",
                C: { emptyTag: true },
                D: "610",
                E: 5,
                F: 2,
                G: { emptyTag: true },
                H: "Inglés",
                I: "Inglés B2**",
              },
            },
            {
              rowNumber: 34,
              cells: {
                A: "** Es imprescindible revisar la Oferta Académica de la Universidad de Destino.",
              },
            },
          ],
        },
      ],
    });

    const workbook = uamEpsOfferConnector.parseWorkbook(bytes, {
      expectedAcademicYear: "2027-28",
      allowedSheets: ["GCID"],
    });

    const bergenId = "11111111-1111-4111-8111-111111111111";
    const rows = buildOfferCurationRows({
      workbook,
      sheetName: "GCID",
      workbookUrl:
        "https://www.uam.es/eps/media/doc/ficticio/oferta-2027-28.xlsx",
      registeredInstitutionsByErasmusCode: new Map([
        [
          "N BERGEN01",
          { id: bergenId, code: "uib", name: "University of Bergen" },
        ],
      ]),
      agreementsByDestInstitutionId: new Map(),
      offersByDestInstitutionId: new Map(),
    });

    expect(rows).toHaveLength(4);

    const romaTre = rows.find((r) => r.erasmusCode === "I ROMA16");
    expect(romaTre?.fullYearOnly).toBe(true);
    expect(romaTre?.openExceptions).not.toContain(
      "period_not_specified_by_months",
    );
    expect(romaTre?.openExceptions).toContain("missing_partner_centre");

    const bergen = rows.find((r) => r.erasmusCode === "N BERGEN01");
    expect(bergen?.rangeLocator).toBe("GCID!A26:K26");
    expect(bergen?.undergraduateSlots).toBe(2);
    expect(bergen?.masterSlots).toBe(0);
    expect(bergen?.monthsExact).toBe("10");
    expect(bergen?.partnerCentre).toBe("Department of Informatics");
    expect(bergen?.registryMatch.destinationInstitutionId).toBe(bergenId);
    expect(bergen?.curationReadiness).toBe("ready_for_human_curation");
    expect(bergen?.openExceptions).toEqual(["period_not_specified_by_months"]);
    expect(bergen?.resolvedFootnotes[0]?.cell).toBe("GCID!A34");
    expect(bergen?.rowCitation).toContain("GCID!A26: N BERGEN01");
    expect(bergen?.rowCitation).toContain("GCID!G26: Máster 0");

    const eindhoven = rows.find((r) => r.erasmusCode === "NL EINDHOV17");
    expect(eindhoven?.unresolvedFootnoteRefs).toEqual(["*"]);
    expect(eindhoven?.openExceptions).toContain("unresolved_footnote_ref");
    expect(eindhoven?.curationReadiness).toBe("needs_human_clarification");

    const brno = rows.find((r) => r.erasmusCode === "CZ BRNO01");
    expect(brno?.partnerCentre).toBeNull();
    expect(brno?.masterSlots).toBeNull();
    expect(brno?.openExceptions).toContain("missing_partner_centre");
    expect(brno?.curationReadiness).toBe("needs_human_clarification");

    const manifest: UamOfferVerificationManifest = {
      schemaVersion: 1,
      command: "verify",
      generatedAt: "2026-12-10T19:30:00.000Z",
      environment: {
        mode: "local_test",
        host: "127.0.0.1",
        port: "55438",
        database: "erasmus",
        sslmode: "none",
        nodeVersion: "24.0.0",
      },
      scope: {
        policyId: "FU-11",
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        extractorVersion: EXPECTED_UAM_OFFER_EXTRACTOR_VERSION,
        normalizerVersion: "uam-eps-offer-xlsx-norm@1.1.0",
        minIntervalSeconds: 5,
        legalNoticeUrl: UAM_EPS_OFFER_LEGAL_NOTICE_URL,
        institution: {
          id: "72ac2cb6-e818-4d8c-a442-1852f95eb13b",
          code: "uam",
          name: "Universidad Autónoma de Madrid",
          website: "https://www.uam.es",
        },
        academicYear: "2027-28",
        sheetName: "GCID",
        landingUrl: "https://www.uam.es/eps/internacional/salientes-erasmus",
        workbookUrl:
          "https://www.uam.es/eps/media/doc/ficticio/oferta-2027-28.xlsx",
        expectedRowCount: 4,
      },
      source: {
        sourceId: "22222222-2222-4222-8222-222222222222",
        registered: true,
        policyOk: true,
        policyIssues: [],
        attemptCount: 2,
        observedHttp304Count: 1,
        observedAr13UnchangedCount: 0,
        minAttemptGapMs: 5005,
        lastAttempt: null,
        captureCount: 1,
      },
      capture: {
        captureId: "33333333-3333-4333-8333-333333333333",
        status: "downloaded",
        capturedAt: "2026-12-10T19:29:00.000Z",
        httpStatus: 200,
        lastModified: "Wed, 02 Dec 2026 08:53:52 GMT",
        etag: null,
        fileKey: `captures/${"a".repeat(64)}`,
        fileSha256: "a".repeat(64),
        normalizedTextSha256: "b".repeat(64),
        normalizerVersion: "uam-eps-offer-xlsx-norm@1.1.0",
        originalPurged: false,
        originalAvailableInStore: true,
      },
      extraction: {
        extractionId: "44444444-4444-4444-8444-444444444444",
        extractorVersion: EXPECTED_UAM_OFFER_EXTRACTOR_VERSION,
        profileId: UAM_EPS_OFFER_CONNECTOR_ID,
        extractedAt: "2026-12-10T19:29:01.000Z",
        fragmentCount: 8,
        piiRemovedCount: 3,
        piiBreakdown: { metadata: 3 },
        piiLeakCount: 0,
        piiLeaks: [],
      },
      review: {
        latestDecision: "pending",
        inReviewQueue: true,
        decidedAt: null,
        sourcesUrlPath: "/equipo/fuentes",
        reviewUrlPath:
          "/equipo/revision?captura=33333333-3333-4333-8333-333333333333#selected-capture",
        institutionsUrlPath: "/equipo/instituciones",
      },
      registryContext: {
        originInstitutionId: "72ac2cb6-e818-4d8c-a442-1852f95eb13b",
        originCentreCount: 1,
        originDegreeCount: 1,
        programmeCount: 0,
        matchingCallCount: 0,
        originAgreementCount: 0,
        originOfferCount: 0,
      },
      workbook: {
        parsedFromStoredBytes: true,
        academicYearsDetected: ["2027-28"],
        strippedPiiMetadataCount: 0,
        sheetTitleBanner: workbook.sheets[0]?.titleBanner ?? null,
        sheetAcademicYear: "2027-28",
        sheetAcademicYearRaw: "2027/28",
        sheetAcademicYearLocator: "GCID!A5",
        headerRowNumber: 6,
        rowCount: 4,
        expectedRowCountMatches: true,
        footnoteCount: 1,
        footnotes: [
          {
            marker: "**",
            text: "Es imprescindible revisar la Oferta Académica de la Universidad de Destino.",
            cell: "GCID!A34",
          },
        ],
        unresolvedFootnoteWarnings: [],
        otherBlockingWarnings: [],
      },
      curation: {
        totalRows: 4,
        readyForHumanCurationCount: 1,
        needsHumanClarificationCount: 3,
        rowsWithMissingPartnerCentre: [
          "I ROMA16 (GCID!C22)",
          "CZ BRNO01 (GCID!C33)",
        ],
        rowsWithUnresolvedFootnote: ["NL EINDHOV17 (GCID!I29: *)"],
        rowsMatchedToRegisteredInstitution: ["N BERGEN01"],
        rows,
      },
      checks: {
        policyOk: true,
        captureOk: true,
        extractionOk: true,
        piiCleanOk: true,
        reviewQueueOk: true,
        workbookYearOk: true,
        expectedRowCountOk: true,
        noUnrecognizedRowsOk: true,
      },
      readyForTeamCuration: true,
      blockingReasons: [],
      humanCurationReminder:
        "Preparado únicamente para curación humana del equipo con 2FA; no crea convenios ni ofertas ni publica automáticamente.",
    };

    const md = renderUamOfferCurationDossierMarkdown(manifest);
    expect(md).toContain("N BERGEN01");
    expect(md).toContain("2027-28");
    expect(md).toContain("no consta en las filas de este XLSX");
    expect(md).toContain(manifest.scope.landingUrl);
    expect(md).toContain("mantener las fechas vacías hasta comprobarlas");
    expect(md).not.toContain("2026-12-01");
    expect(md).not.toContain("2026-12-17");
    expect(md).not.toContain("2025/26");
    expect(md).not.toContain("60 ECTS");
    expect(md).toContain("NL EINDHOV17 (GCID!I29: *)");
    expect(md).toContain("CZ BRNO01 (GCID!C33)");
    expect(md).toContain(
      "/equipo/revision?captura=33333333-3333-4333-8333-333333333333#selected-capture",
    );
  });
});
