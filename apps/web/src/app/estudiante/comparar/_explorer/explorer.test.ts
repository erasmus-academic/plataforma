import type { DestinationScreeningItem } from "@ea/engine";
import { describe, expect, it } from "vitest";
import {
  type ExplorerInput,
  explorerHref,
  explorerView,
  parseExplorerQuery,
} from "./explorer";

const offer = (
  over: Partial<DestinationScreeningItem["offers"][number]> = {},
) =>
  ({
    offerId: "of",
    programmeName: "Erasmus+ Estudios",
    sourceUrl: "https://convocatoria.example/oferta",
    callId: "call",
    callTitle: "Convocatoria Erasmus+ 2026/27",
    academicYear: "2026-27",
    places: 2,
    months: "5",
    languages: ["Inglés"],
    languageRequirement: "B2",
    applicationOpensAt: null,
    applicationClosesAt: null,
    callDeadlines: [
      {
        key: "general",
        label: "Plazo de solicitud general",
        startsAt: "2026-11-01",
        endsAt: "2026-12-20",
        sourceUrl: "https://convocatoria.example/plazos",
        sourceQuote: "Del 1 de noviembre al 20 de diciembre.",
      },
    ],
    callSourceUrl: "https://convocatoria.example",
    ...over,
  }) as DestinationScreeningItem["offers"][number];

const item = (
  id: string,
  name: string,
  country: string,
  over: Partial<DestinationScreeningItem> = {},
) =>
  ({
    destinationInstitutionId: id,
    destinationInstitutionCode: id.toUpperCase(),
    destinationInstitutionName: name,
    destinationInstitutionCountry: country,
    screeningStatus: "disponible",
    notice: "",
    coverage: {
      status: "disponible",
      totalCurrentEditions: 5,
      editionsWithContents: 5,
      editionsWithLearningOutcomes: 5,
      editionsWithAcademicDetails: 5,
    },
    period: { status: "compatible", citations: [] },
    language: { status: "compatible", citations: [] },
    candidateCount: 3,
    confirmedCandidateCount: 3,
    unconfirmedCount: 0,
    excludedByRuleCount: 0,
    totalPlaces: 2,
    offers: [offer({ offerId: `of-${id}` })],
    courses: [],
    ...over,
  }) as DestinationScreeningItem;

const analysis = (
  id: string,
  destination: string,
  over: Partial<ExplorerInput["analyses"][number]> = {},
): ExplorerInput["analyses"][number] => ({
  id,
  destinationInstitutionId: destination,
  status: "completed",
  isPartial: false,
  createdAt: new Date("2026-12-08T10:00:00Z"),
  blocks: [
    { status: "recomendada", originCreditsTotal: "12" },
    { status: "condicional", originCreditsTotal: "6" },
  ],
  ...over,
});

function input(over: Partial<ExplorerInput> = {}): ExplorerInput {
  return {
    screening: [
      item("bo", "Università di Bologna", "Italia"),
      item("dr", "TU Dresden", "Alemania", {
        screeningStatus: "con_datos_por_confirmar",
        totalPlaces: 1,
        coverage: {
          status: "parcial",
          totalCurrentEditions: 5,
          editionsWithContents: 2,
          editionsWithLearningOutcomes: 2,
          editionsWithAcademicDetails: 2,
        },
        offers: [offer({ offerId: "of-dr", languages: ["Alemán"], places: 1 })],
      }),
      item("br", "Brno University of Technology", "Chequia", {
        totalPlaces: 3,
      }),
    ],
    interests: [
      {
        id: "i-dr",
        destinationInstitutionId: "dr",
        offerId: null,
        priority: 1,
        notes: "Revisar idioma.",
      },
      {
        id: "i-pz",
        destinationInstitutionId: "pz",
        offerId: null,
        priority: null,
        notes: null,
      },
    ],
    extraInstitutions: [
      { id: "pz", code: "PPKE", name: "Pázmány Péter", country: "Hungría" },
    ],
    analyses: [
      analysis("a-bo", "bo"),
      analysis("a-br", "br", { status: "running", blocks: [] }),
    ],
    totals: new Map([["a-bo", { credits: "30", system: "ECTS" }]]),
    query: parseExplorerQuery({}),
    path: "/estudiante/comparar",
    ...over,
  };
}

describe("explorerView (M6-10)", () => {
  it("lists the offer and the studied destinations without one", () => {
    const view = explorerView(input());
    expect(view.offered).toBe(3);
    expect(view.academicYear).toBe("2026-27");
    // Recommended credits first; the rest by name.
    expect(view.rows.map((r) => r.id)).toEqual(["bo", "br", "pz", "dr"]);
    expect(view.rows.find((r) => r.id === "pz")).toMatchObject({
      status: "sin_oferta",
      inStudy: true,
      interestId: "i-pz",
    });
  });

  it("shows the recommended figure only where its total is proven", () => {
    const rows = explorerView(input()).rows;
    expect(rows.find((r) => r.id === "bo")?.analysis).toEqual({
      kind: "resultado",
      recommended: "12",
      total: "30",
      system: "ECTS",
      href: "/estudiante/analisis/a-bo",
    });
    expect(rows.find((r) => r.id === "br")?.analysis.kind).toBe("analizando");
    expect(
      explorerView(input({ totals: new Map() })).rows.find((r) => r.id === "bo")
        ?.analysis.kind,
    ).toBe("sin_comparar");
    expect(rows.find((r) => r.id === "dr")?.analysis.kind).toBe("sin_analisis");
  });

  it("searches name, code and country without accents or case", () => {
    const view = explorerView(
      input({ query: parseExplorerQuery({ q: "hungria" }) }),
    );
    expect(view.rows.map((r) => r.id)).toEqual(["pz"]);
    expect(
      explorerView(input({ query: parseExplorerQuery({ q: "BO" }) })).rows.map(
        (r) => r.id,
      ),
    ).toEqual(["bo"]);
  });

  it("filters by English, complete guides, analysed and in study", () => {
    const ids = (filtro: string) =>
      explorerView(input({ query: parseExplorerQuery({ filtro }) })).rows.map(
        (r) => r.id,
      );
    expect(ids("ingles")).toEqual(["bo", "br"]);
    expect(ids("guias")).toEqual(["bo", "br"]);
    expect(ids("analizados")).toEqual(["bo", "br"]);
    expect(ids("estudio")).toEqual(["pz", "dr"]);
    expect(ids("estudio,guias")).toEqual([]);
    // Unknown filters are ignored.
    expect(ids("precedentes")).toHaveLength(4);
  });

  it("sorts by places or name, and keeps the selection in the URL", () => {
    const view = explorerView(
      input({ query: parseExplorerQuery({ orden: "plazas", destino: "dr" }) }),
    );
    expect(view.rows.map((r) => r.id)).toEqual(["br", "bo", "dr", "pz"]);
    expect(view.detail?.id).toBe("dr");
    expect(view.detail).toMatchObject({
      notes: "Revisar idioma.",
      deadlines: [
        {
          label: "Plazo de solicitud general",
          startsAt: "2026-11-01",
          endsAt: "2026-12-20",
          sourceUrl: "https://convocatoria.example/plazos",
        },
      ],
    });
    expect(view.rows[0]?.href).toBe(
      "/estudiante/comparar?orden=plazas&destino=br",
    );
    // An unknown selection falls back to the first row.
    expect(
      explorerView(input({ query: parseExplorerQuery({ destino: "nope" }) }))
        .detail?.id,
    ).toBe("bo");
  });

  it("keeps the rule behind each verdict, the candidates and the offer", () => {
    const rule = (ruleId: string) => ({
      ruleId,
      type: "period" as never,
      verdict: "cumple" as const,
      sourceUrl: `https://centro.example/${ruleId}`,
      sourceQuote: "El periodo de la movilidad será el del curso.",
    });
    const view = explorerView(
      input({
        screening: [
          item("dr", "TU Dresden", "Alemania", {
            notice: "Hay asignaturas por confirmar.",
            period: {
              status: "compatible",
              citations: [rule("r1"), rule("r1")],
            },
            language: { status: "compatible", citations: [rule("r2")] },
            candidateCount: 4,
            confirmedCandidateCount: 3,
            unconfirmedCount: 1,
            excludedByRuleCount: 2,
          }),
        ],
        query: parseExplorerQuery({ destino: "dr" }),
      }),
    );
    expect(view.detail).toMatchObject({
      priority: 1,
      notice: "Hay asignaturas por confirmar.",
      candidates: { total: 4, confirmed: 3, unconfirmed: 1, excluded: 2 },
      offers: [
        {
          programme: "Erasmus+ Estudios",
          places: 2,
          sourceUrl: "https://convocatoria.example/oferta",
        },
      ],
    });
    expect(view.detail?.rules.map((r) => [r.dimension, r.sourceUrl])).toEqual([
      ["periodo", "https://centro.example/r1"],
      ["idioma", "https://centro.example/r2"],
    ]);
    // A studied destination without offer claims nothing.
    const pz = explorerView(input()).rows.find((r) => r.id === "pz");
    expect(pz).toMatchObject({ rules: [], candidates: null, offers: [] });
  });

  it("names countries and months for people", () => {
    const view = explorerView(
      input({
        screening: [
          item("br", "Brno", "CZ", {
            offers: [offer({ offerId: "of-br", months: "5.00" })],
          }),
        ],
      }),
    );
    expect(view.rows[0]).toMatchObject({ country: "Chequia", months: "5" });
    // A search by the country's name finds it although the data has a code.
    expect(
      explorerView(
        input({
          screening: [item("br", "Brno", "CZ")],
          query: parseExplorerQuery({ q: "chequia" }),
        }),
      ).rows.map((r) => r.id),
    ).toEqual(["br"]);
  });

  it("builds URLs that keep the rest of the query", () => {
    const query = parseExplorerQuery({ q: "ital", filtro: "ingles" });
    expect(
      explorerHref("/estudiante/comparar", query, {
        filters: ["ingles", "guias"],
      }),
    ).toBe("/estudiante/comparar?q=ital&filtro=ingles%2Cguias");
    expect(explorerHref("/estudiante/comparar", parseExplorerQuery({}))).toBe(
      "/estudiante/comparar",
    );
  });
});
