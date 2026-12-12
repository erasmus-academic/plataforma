import { describe, expect, it } from "vitest";
import {
  containsForbiddenAcademicTerm,
  verifyLiteralCitations,
} from "./analysis-citations.ts";
import type { AnalysisFragmentInput } from "./analysis-types.ts";

const FRAG_1_ID = "11111111-1111-4111-8111-111111111111";
const FRAG_2_ID = "22222222-2222-4222-8222-222222222222";
const UNKNOWN_FRAG_ID = "99999999-9999-4999-8999-999999999999";

function makeFragments(): Map<string, AnalysisFragmentInput> {
  return new Map([
    [
      FRAG_1_ID,
      {
        id: FRAG_1_ID,
        extractionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        field: "contents",
        text: "Relational databases, normalization up to BCNF, SQL query optimization and ACID transactions.",
        sourceUrl: "https://example.test/guide-dest-db",
      },
    ],
    [
      FRAG_2_ID,
      {
        id: FRAG_2_ID,
        extractionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        field: "learning_outcomes",
        text: "Diseño de esquemas relacionales, álgebra relacional y control de concurrencia.",
        sourceUrl: "https://example.test/guide-orig-db",
      },
    ],
  ]);
}

describe("analysis-citations (literal citation verification and wording guard)", () => {
  it("keeps literal evidence by ID without copying an unsafe link from a stored fragment", () => {
    const fragments = makeFragments();
    const fragment = fragments.get(FRAG_1_ID);
    if (!fragment) throw new Error("Missing fragment");
    fragment.sourceUrl =
      "https://example.test/guide?email=fixture%40example.test";
    const claim = {
      fragmentId: FRAG_1_ID,
      quotedText: "Relational databases",
      rationale: "El temario incluye bases de datos relacionales.",
    };
    expect(verifyLiteralCitations([claim], fragments)).toEqual({
      verified: [{ ...claim, sourceUrl: null }],
      discarded: [],
    });
  });

  it("keeps claims whose quotedText appears verbatim in the referenced fragment", () => {
    const result = verifyLiteralCitations(
      [
        {
          fragmentId: FRAG_1_ID,
          quotedText: "normalization up to BCNF, SQL query optimization",
          rationale: "El temario cubre normalización y optimización SQL.",
        },
        {
          fragmentId: FRAG_2_ID,
          quotedText: "álgebra relacional y control de concurrencia",
          rationale: "Coincide en resultados de aprendizaje de bases de datos.",
        },
      ],
      makeFragments(),
    );

    expect(result.discarded).toEqual([]);
    expect(result.verified).toEqual([
      {
        fragmentId: FRAG_1_ID,
        quotedText: "normalization up to BCNF, SQL query optimization",
        rationale: "El temario cubre normalización y optimización SQL.",
        sourceUrl: "https://example.test/guide-dest-db",
      },
      {
        fragmentId: FRAG_2_ID,
        quotedText: "álgebra relacional y control de concurrencia",
        rationale: "Coincide en resultados de aprendizaje de bases de datos.",
        sourceUrl: "https://example.test/guide-orig-db",
      },
    ]);
  });

  it("discards hallucinated, paraphrased, case-altered, and unknown-fragment quotes", () => {
    const result = verifyLiteralCitations(
      [
        {
          fragmentId: FRAG_1_ID,
          quotedText: "Relational databases and distributed NoSQL consensus",
          rationale: "Texto alucinado que no aparece en el fragmento.",
        },
        {
          fragmentId: FRAG_1_ID,
          quotedText: "NORMALIZATION UP TO BCNF",
          rationale: "Alteración de mayúsculas que no es cita literal.",
        },
        {
          fragmentId: UNKNOWN_FRAG_ID,
          quotedText: "normalization up to BCNF",
          rationale: "Fragmento inexistente.",
        },
        {
          fragmentId: FRAG_1_ID,
          quotedText: "   ",
          rationale: "Cita vacía.",
        },
        {
          fragmentId: FRAG_1_ID,
          quotedText: "ACID transactions",
          rationale: "   ",
        },
      ],
      makeFragments(),
    );

    expect(result.verified).toEqual([]);
    expect(result.discarded).toEqual([
      {
        fragmentId: FRAG_1_ID,
        quotedText: "Relational databases and distributed NoSQL consensus",
        reason: "not_literal_substring",
      },
      {
        fragmentId: FRAG_1_ID,
        quotedText: "NORMALIZATION UP TO BCNF",
        reason: "not_literal_substring",
      },
      {
        fragmentId: UNKNOWN_FRAG_ID,
        quotedText: "normalization up to BCNF",
        reason: "unknown_fragment",
      },
      {
        fragmentId: FRAG_1_ID,
        quotedText: "   ",
        reason: "empty_quote",
      },
      {
        fragmentId: FRAG_1_ID,
        quotedText: "ACID transactions",
        reason: "empty_rationale",
      },
    ]);
  });

  it("discards claims whose rationale uses forbidden academic endorsement terms", () => {
    expect(
      containsForbiddenAcademicTerm("Asignatura aprobada automáticamente"),
    ).toBe(true);
    expect(
      containsForbiddenAcademicTerm("Queda convalidada por la facultad"),
    ).toBe(true);
    expect(containsForbiddenAcademicTerm("Créditos reconocidos al 100%")).toBe(
      true,
    );
    expect(
      containsForbiddenAcademicTerm("Recomendación basada en temario"),
    ).toBe(false);

    const result = verifyLiteralCitations(
      [
        {
          fragmentId: FRAG_1_ID,
          quotedText: "ACID transactions",
          rationale: "Esta asignatura queda convalidada con la de origen.",
        },
        {
          fragmentId: FRAG_1_ID,
          quotedText: "SQL query optimization",
          rationale: "Cobertura de optimización de consultas SQL.",
        },
      ],
      makeFragments(),
    );

    expect(result.verified).toHaveLength(1);
    expect(result.verified[0]?.quotedText).toBe("SQL query optimization");
    expect(result.discarded).toEqual([
      {
        fragmentId: FRAG_1_ID,
        quotedText: "ACID transactions",
        reason: "forbidden_wording",
      },
    ]);
  });

  it("deduplicates identical verified citations while preserving order", () => {
    const result = verifyLiteralCitations(
      [
        {
          fragmentId: FRAG_1_ID,
          quotedText: "ACID transactions",
          rationale: "Cubre transacciones ACID.",
        },
        {
          fragmentId: FRAG_1_ID.toUpperCase(),
          quotedText: "ACID transactions",
          rationale: "Duplicado con distinto casing en UUID.",
        },
      ],
      makeFragments(),
    );

    expect(result.verified).toHaveLength(1);
    expect(result.discarded).toEqual([]);
  });
});
