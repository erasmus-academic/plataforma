import type { EditionSnapshotRecord } from "@ea/catalog";
import type { AnalysisDetailRecord } from "@ea/engine";
import { proposalDraftSaveInput } from "@ea/mobility";
import { describe, expect, it } from "vitest";
import { buildProposalSeed, type SeedFragment } from "./proposal-seed";

const ORIGIN = "10000000-0000-4000-8000-000000000001";
const DESTINATION = "20000000-0000-4000-8000-000000000002";
const ANALYSIS = "30000000-0000-4000-8000-000000000003";
const BLOCK_1 = "40000000-0000-4000-8000-000000000004";
const BLOCK_2 = "40000000-0000-4000-8000-000000000005";
const ORIG_ED = "11111111-1111-4111-8111-111111111111";
const DEST_ED = "22222222-2222-4222-8222-222222222222";
const MISSING_ED = "22222222-2222-4222-8222-222222222299";
const FRAGMENT = "50000000-0000-4000-8000-000000000006";
const FRAGMENT_NO_URL = "50000000-0000-4000-8000-000000000007";
const RULE = "60000000-0000-4000-8000-000000000008";
const EXTRACTION = "70000000-0000-4000-8000-000000000009";

function edition(
  editionId: string,
  institutionId: string,
  code: string,
): EditionSnapshotRecord {
  return {
    editionId,
    courseId: `${editionId.slice(0, -1)}0`,
    institutionId,
    code,
    title: `Asignatura ficticia ${code}`,
    academicYear: "2026-27",
    creditsValue: "6",
    creditsSystem: "ECTS",
    periodRaw: "Primer cuatrimestre",
    periodNormalized: "S1",
    languages: ["Español"],
    extractionId: EXTRACTION,
    status: "published",
    publishedAt: new Date("2026-09-20T10:00:00Z"),
    sourceUrl: `https://example.test/guias/${code}`,
    capturedAt: new Date("2026-09-15T10:00:00Z"),
    fieldFragmentRefs: {},
  };
}

const analysis: AnalysisDetailRecord = {
  id: ANALYSIS,
  userId: "synthetic-student",
  originInstitutionId: ORIGIN,
  destinationInstitutionId: DESTINATION,
  contextId: "80000000-0000-4000-8000-00000000000a",
  inputFingerprint: "f".repeat(64),
  status: "completed",
  isPartial: false,
  similarityModelVersion: "base-lexical-v1",
  llmModelVersion: null,
  promptVersion: null,
  ruleVerdicts: [],
  disclaimer: "Esto es una recomendación. Decide tu universidad.",
  createdAt: new Date("2026-10-01T10:00:00Z"),
  completedAt: new Date("2026-10-01T10:01:00Z"),
  blocks: [
    {
      id: BLOCK_1,
      analysisId: ANALYSIS,
      blockIndex: 0,
      originCourseEditionIds: [ORIG_ED],
      destinationCourseEditionIds: [DEST_ED],
      status: "recomendada",
      originCreditsTotal: "6",
      destinationCreditsTotal: "6",
      creditsSystem: "ECTS",
      ruleVerdicts: [
        {
          ruleId: RULE,
          type: "block_credits",
          verdict: "cumple",
          sourceUrl: "https://example.test/norma",
          sourceQuote: "Cita ficticia.",
        },
        {
          ruleId: null,
          type: "language",
          verdict: "no_se_puede_comprobar",
          sourceUrl: null,
          sourceQuote: null,
        },
      ],
      claims: [
        {
          id: "c1",
          blockId: BLOCK_1,
          fragmentId: FRAGMENT,
          quotedText: "Modelo relacional y SQL.",
          rationale: "Temario equivalente.",
        },
        {
          id: "c2",
          blockId: BLOCK_1,
          fragmentId: FRAGMENT_NO_URL,
          quotedText: "Sin fuente pública.",
          rationale: "No se puede citar.",
        },
      ],
      doubts: [
        {
          id: "d-block",
          analysisId: ANALYSIS,
          blockId: BLOCK_1,
          code: "check_lab_language",
          message: "Confirmar el idioma de las prácticas.",
          sourceUrl: "https://example.test/guias/DEST",
        },
      ],
    },
    {
      id: BLOCK_2,
      analysisId: ANALYSIS,
      blockIndex: 1,
      originCourseEditionIds: [ORIG_ED],
      destinationCourseEditionIds: [MISSING_ED],
      status: "condicional",
      originCreditsTotal: "6",
      destinationCreditsTotal: "6",
      creditsSystem: "ECTS",
      ruleVerdicts: [],
      claims: [],
      doubts: [
        {
          id: "d-dropped-block",
          analysisId: ANALYSIS,
          blockId: BLOCK_2,
          code: "missing_guide",
          message: "Falta la guía de destino.",
          sourceUrl: "javascript:alert(1)",
        },
      ],
    },
  ],
  doubts: [
    {
      id: "d-general",
      analysisId: ANALYSIS,
      blockId: null,
      code: "general",
      message: "Revisar el calendario del destino.",
      sourceUrl: null,
    },
    {
      // Repeats a rule verdict, already shown in «Comprobaciones».
      id: "d-rule",
      analysisId: ANALYSIS,
      blockId: null,
      code: "rule_minimum_load_not_verifiable",
      message:
        "No consta una norma vigente con fuente para comprobar carga mínima.",
      sourceUrl: null,
    },
  ],
};

const fragments: SeedFragment[] = [
  {
    id: FRAGMENT,
    sourceUrl: "https://example.test/guias/DEST",
    capturedAt: new Date("2026-09-15T10:00:00Z"),
    textFingerprint: "a".repeat(64),
  },
  {
    id: FRAGMENT_NO_URL,
    sourceUrl: null,
    capturedAt: null,
    textFingerprint: null,
  },
];

describe("buildProposalSeed (I2-10)", () => {
  const seed = buildProposalSeed(
    analysis,
    [edition(ORIG_ED, ORIGIN, "ORIG"), edition(DEST_ED, DESTINATION, "DEST")],
    fragments,
  );

  it("keeps complete blocks with their honest status, editions, rules and cited quotes", () => {
    expect(seed.blocks).toHaveLength(1);
    const [block] = seed.blocks;
    expect(block?.id).toBe(BLOCK_1);
    expect(block?.status).toBe("recomendada");
    expect(block?.analysisId).toBe(ANALYSIS);
    expect(block?.ruleIds).toEqual([RULE]);
    expect(block?.originItems[0]).toMatchObject({
      editionId: ORIG_ED,
      code: "ORIG",
      creditsValue: "6",
      period: "S1",
      sourceUrl: "https://example.test/guias/ORIG",
      sourceDate: "2026-09-15T10:00:00.000Z",
    });
    expect(block?.citations).toEqual([
      {
        fragmentId: FRAGMENT,
        quote: "Modelo relacional y SQL.",
        sourceUrl: "https://example.test/guias/DEST",
        capturedAt: "2026-09-15T10:00:00.000Z",
        locator: null,
        textFingerprint: "a".repeat(64),
      },
    ]);
  });

  it("copies the open questions, unlinking blocks that were left out and unsafe URLs, and leaves out rule verdicts", () => {
    expect(seed.doubts).toEqual([
      {
        id: "d-general",
        text: "Revisar el calendario del destino.",
        resolved: false,
        blockId: null,
        sourceUrl: null,
      },
      {
        id: "d-block",
        text: "Confirmar el idioma de las prácticas.",
        resolved: false,
        blockId: BLOCK_1,
        sourceUrl: "https://example.test/guias/DEST",
      },
      {
        id: "d-dropped-block",
        text: "Falta la guía de destino.",
        resolved: false,
        blockId: null,
        sourceUrl: null,
      },
    ]);
  });

  it("produces a body the strict draft schema accepts", () => {
    const parsed = proposalDraftSaveInput.safeParse({
      destinationInstitutionId: seed.destinationInstitutionId,
      title: "Propuesta ficticia",
      academicYear: "2026-27",
      period: "S1",
      blocks: seed.blocks,
      doubts: seed.doubts,
    });
    expect(parsed.success).toBe(true);
  });
});
