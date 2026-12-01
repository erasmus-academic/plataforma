import { describe, expect, it } from "vitest";
import {
  agreementInput,
  callInput,
  entryInput,
  offerInput,
  programmeInput,
} from "./validation.ts";

const source = {
  sourceUrl: "https://example.test/plan",
  sourceQuote: "Fragmento de prueba.",
};
const id = "872f9363-64a8-4241-bb88-1d5891e9336b";

const inputs = {
  institution: {
    code: "TEST",
    name: "Universidad de prueba",
    country: "País de prueba",
    website: "https://example.test",
  },
  centre: { institutionId: id, name: "Centro de prueba" },
  degree: {
    institutionId: id,
    name: "Titulación de prueba",
    level: "Nivel de prueba",
  },
  studyPlan: { degreeId: id, code: "TEST-1", validFrom: "2026-09-01" },
  planCohort: { studyPlanId: id, academicYear: "2026-27" },
  vocabularyTerm: {
    institutionId: id,
    key: "TEST",
    label: "Término de prueba",
    scope: "Ámbito de prueba",
    validFrom: "2026-09-01",
  },
};

describe("institution curation inputs", () => {
  it.each(Object.keys(inputs) as (keyof typeof inputs)[])(
    "%s requires both parts of the source",
    (kind) => {
      const schema = entryInput[kind];
      const input = inputs[kind];
      expect(schema.safeParse({ ...input, ...source }).success).toBe(true);
      expect(schema.safeParse(input).success).toBe(false);
      expect(
        schema.safeParse({ ...input, ...source, sourceQuote: " \n\t" }).success,
      ).toBe(false);
      expect(
        schema.safeParse({
          ...input,
          ...source,
          sourceUrl: "javascript:alert(1)",
        }).success,
      ).toBe(false);
      expect(
        schema.safeParse({
          ...input,
          ...source,
          sourceUrl: "https://user:password@example.test",
        }).success,
      ).toBe(false);
    },
  );

  it("requires a real date and an ordered period", () => {
    const plan = { ...source, ...inputs.studyPlan };
    expect(
      entryInput.studyPlan.safeParse({ ...plan, validFrom: "2026-02-29" })
        .success,
    ).toBe(false);
    expect(
      entryInput.studyPlan.safeParse({ ...plan, validUntil: "2026-08-31" })
        .success,
    ).toBe(false);
    expect(
      entryInput.studyPlan.parse({ ...plan, validUntil: "" }).validUntil,
    ).toBeNull();
    expect(
      entryInput.vocabularyTerm.safeParse({
        ...source,
        ...inputs.vocabularyTerm,
        validUntil: "2026-08-31",
      }).success,
    ).toBe(false);
  });

  it("validates the year of entry and both sides of the year boundary", () => {
    const cohort = { ...source, ...inputs.planCohort };
    for (const academicYear of ["2026", "2026-28", "2026-2027", "0000-01"]) {
      expect(
        entryInput.planCohort.safeParse({ ...cohort, academicYear }).success,
      ).toBe(false);
    }
    expect(
      entryInput.planCohort.parse({ ...cohort, academicYear: "2099-00" })
        .academicYear,
    ).toBe("2099-00");
  });
});

describe("mobility offer model inputs (I3-01)", () => {
  const otherId = "11111111-2222-4333-8444-555555555555";

  it("requires valid sourceUrl and non-empty sourceQuote across programme, call, agreement and offer", () => {
    const cases = [
      {
        schema: programmeInput,
        base: { code: "ERASMUS-KA131", name: "Erasmus+ KA131" },
      },
      {
        schema: callInput,
        base: {
          programmeId: id,
          institutionId: id,
          academicYear: "2026-27",
          title: "Convocatoria 2026-27",
        },
      },
      {
        schema: agreementInput,
        base: {
          programmeId: id,
          originInstitutionId: id,
          destinationInstitutionId: otherId,
          validFrom: "2026-09-01",
        },
      },
      {
        schema: offerInput,
        base: {
          callId: id,
          agreementId: id,
          degreeId: id,
          places: 2,
          months: "5",
          level: "Grado",
          languages: ["Inglés", "inglés", "Alemán"],
        },
      },
    ];

    for (const { schema, base } of cases) {
      expect(schema.safeParse({ ...base, ...source }).success).toBe(true);
      expect(schema.safeParse(base).success).toBe(false);
      expect(
        schema.safeParse({ ...base, ...source, sourceQuote: "  \t " }).success,
      ).toBe(false);
    }
  });

  it("enforces deadline ordering, distinct agreement institutions, positive places/months and language deduplication", () => {
    expect(
      callInput.safeParse({
        ...source,
        programmeId: id,
        institutionId: id,
        academicYear: "2026-27",
        title: "Convocatoria 2026-27",
        applicationOpensAt: "2026-12-17",
        applicationClosesAt: "2026-12-01",
      }).success,
    ).toBe(false);

    expect(
      callInput.safeParse({
        ...source,
        programmeId: id,
        institutionId: id,
        academicYear: "2026-27",
        title: "Convocatoria 2026-27",
        deadlines: [
          {
            key: "la-s1",
            label: "Entrega LA S1",
            startsAt: "2026-07-10",
            endsAt: "2026-07-01",
            ...source,
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      agreementInput.safeParse({
        ...source,
        programmeId: id,
        originInstitutionId: id,
        destinationInstitutionId: id,
        validFrom: "2026-09-01",
      }).success,
    ).toBe(false);

    expect(
      offerInput.safeParse({
        ...source,
        callId: id,
        agreementId: id,
        degreeId: id,
        places: 0,
      }).success,
    ).toBe(false);

    expect(
      offerInput.safeParse({
        ...source,
        callId: id,
        agreementId: id,
        degreeId: id,
        places: 2,
        months: "0",
      }).success,
    ).toBe(false);

    const parsedOffer = offerInput.parse({
      ...source,
      callId: id,
      agreementId: id,
      degreeId: id,
      places: 3,
      months: "4.5",
      languages: ["Inglés", "inglés", "Noruego"],
    });
    expect(parsedOffer.months).toBe("4.5");
    expect(parsedOffer.languages).toEqual(["Inglés", "Noruego"]);
  });
});
