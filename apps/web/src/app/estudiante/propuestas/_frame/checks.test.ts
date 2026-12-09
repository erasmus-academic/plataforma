import type { RuleRecord } from "@ea/institutions";
import { describe, expect, it } from "vitest";
import { type DraftChecksInput, draftChecks } from "./checks";

const rule = (
  id: string,
  type: RuleRecord["type"],
  params: RuleRecord["params"],
): RuleRecord =>
  ({
    id,
    institutionId: "o",
    centreId: null,
    degreeId: null,
    studyPlanId: null,
    previousId: null,
    type,
    params,
    status: "published",
    validFrom: "2026-09-01",
    validUntil: null,
    sourceUrl: `https://norma.example/${id}`,
    sourceQuote: `Cita de ${id}`,
  }) as RuleRecord;

const item = (
  courseId: string,
  credits: string,
  over: Partial<DraftChecksInput["blocks"][number]["originItems"][number]> = {},
) => ({
  editionId: `e-${courseId}`,
  courseId,
  code: courseId.toUpperCase(),
  title: `Asignatura ${courseId}`,
  creditsValue: credits,
  creditsSystem: "ECTS",
  period: "S2" as const,
  academicYear: "2026-27",
  sourceUrl: null,
  sourceDate: null,
  extractionId: null,
  ...over,
});

function input(over: Partial<DraftChecksInput> = {}): DraftChecksInput {
  return {
    blocks: [
      { originItems: [item("est", "6")], destinationItems: [item("adp", "6")] },
      {
        originItems: [item("red", "6")],
        destinationItems: [item("reti", "4")],
      },
    ],
    doubts: [{ resolved: false }, { resolved: true }],
    period: "S2",
    rules: [
      rule("r-credits", "block_credits", { system: "ECTS", tolerance: "1" }),
      rule("r-period", "period", { compatible: { S2: ["S2"] } }),
    ],
    scope: { institutionId: "o" },
    asOf: "2026-12-09",
    declaredLanguages: ["Inglés"],
    editionLanguages: new Map([
      ["e-adp", ["Italiano"]],
      ["e-reti", ["Inglés"]],
    ]),
    selection: [
      {
        courseId: "est",
        editionId: "e-est",
        title: "Estadística II",
        credits: "6",
        system: "ECTS",
      },
      {
        courseId: "red",
        editionId: "e-red",
        title: "Redes I",
        credits: "6",
        system: "ECTS",
      },
      {
        courseId: "ia",
        editionId: "e-ia",
        title: "Inteligencia Artificial",
        credits: "6",
        system: "ECTS",
      },
    ],
    ...over,
  };
}

const find = (
  checks: ReturnType<typeof draftChecks>,
  kind: string,
  type?: string,
) =>
  checks.find(
    (c) =>
      c.kind === kind && (!type || (c.kind === "norma" && c.type === type)),
  );

describe("draftChecks (M6-11, block 3)", () => {
  it("compares the blocks with today's selection", () => {
    expect(find(draftChecks(input()), "seleccion")).toEqual({
      kind: "seleccion",
      verdict: "no_cumple",
      inBlocks: "12",
      total: "18",
      system: "ECTS",
      missing: ["Inteligencia Artificial"],
    });
  });

  it("recognises a course by its edition when the block item has no course id", () => {
    const byEdition = input({
      blocks: [
        {
          originItems: [item("est", "6", { courseId: null })],
          destinationItems: [item("adp", "6")],
        },
      ],
    });
    expect(find(draftChecks(byEdition), "seleccion")).toMatchObject({
      missing: ["Redes I", "Inteligencia Artificial"],
    });
  });

  it("evaluates the centre's rules on each block, with their quotes", () => {
    const checks = draftChecks(input());
    // Block 2: 6 against 4 is beyond ±1.
    expect(find(checks, "norma", "block_credits")).toEqual({
      kind: "norma",
      type: "block_credits",
      verdict: "no_cumple",
      noRule: false,
      blocks: [{ number: 2, verdict: "no_cumple" }],
      checked: 2,
      sources: [
        { quote: "Cita de r-credits", url: "https://norma.example/r-credits" },
      ],
    });
    expect(find(checks, "norma", "period")).toMatchObject({
      verdict: "cumple",
      blocks: [],
    });
  });

  it("never says a rule is met when no sourced rule applies", () => {
    const checks = draftChecks(input());
    expect(find(checks, "norma", "language")).toMatchObject({
      verdict: "no_se_puede_comprobar",
      noRule: true,
      sources: [],
    });
    expect(find(checks, "norma", "minimum_load")).toMatchObject({
      verdict: "no_se_puede_comprobar",
      noRule: true,
    });
  });

  it("compares languages with the declared ones only when a rule asks", () => {
    const withLanguage = input({
      rules: [
        rule("r-lang", "language", {
          evidence: "declared_or_accredited",
          match: "any",
        }),
      ],
    });
    expect(find(draftChecks(withLanguage), "norma", "language")).toMatchObject({
      noRule: false,
      // Italian is not among the declared languages in block 1, and without
      // accredited certificates that cannot be ruled out: unknown, not «no».
      verdict: "no_se_puede_comprobar",
      blocks: [{ number: 1, verdict: "no_se_puede_comprobar" }],
    });
  });

  it("finds a course counted twice and the open doubts", () => {
    const twice = input({
      blocks: [
        {
          originItems: [item("est", "6")],
          destinationItems: [item("adp", "6")],
        },
        { originItems: [item("est", "6")], destinationItems: [item("x", "6")] },
      ],
    });
    const checks = draftChecks(twice);
    expect(find(checks, "doble_conteo")).toEqual({
      kind: "doble_conteo",
      verdict: "no_cumple",
      repeated: ["Asignatura est"],
    });
    expect(find(checks, "dudas")).toEqual({
      kind: "dudas",
      verdict: "no_se_puede_comprobar",
      open: 1,
    });
  });

  it("does not compare credits it cannot add up", () => {
    const mixed = input({
      selection: [
        {
          courseId: "est",
          editionId: "e-est",
          title: "Estadística II",
          credits: "6",
          system: "ECTS",
        },
        {
          courseId: "red",
          editionId: null,
          title: "Redes I",
          credits: null,
          system: null,
        },
      ],
    });
    expect(find(draftChecks(mixed), "seleccion")).toMatchObject({
      verdict: "no_se_puede_comprobar",
      total: null,
    });
    // An empty draft has nothing for the rules to evaluate.
    const empty = draftChecks(input({ blocks: [] }));
    expect(empty.map((c) => c.kind)).toEqual([
      "seleccion",
      "doble_conteo",
      "dudas",
    ]);
  });
});
