import { describe, expect, it } from "vitest";
import {
  EvaluationDatasetError,
  parseEvaluationSuiteJson,
  parsePublicEvaluationCsv,
} from "./evaluation-csv.ts";

describe("parsePublicEvaluationCsv (I2-03 / I2-11)", () => {
  it("parses a valid 3-column UTF-8 CSV (including BOM) with closed labels", () => {
    const csv = [
      "\uFEFForigin_edition_id,destination_edition_id,label",
      "11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222221,equivalente",
      "11111111-1111-4111-8111-111111111112,22222222-2222-4222-8222-222222222222,parcial",
      "11111111-1111-4111-8111-111111111113,22222222-2222-4222-8222-222222222223,no",
    ].join("\n");

    expect(parsePublicEvaluationCsv(csv)).toEqual([
      {
        originEditionId: "11111111-1111-4111-8111-111111111111",
        destinationEditionId: "22222222-2222-4222-8222-222222222221",
        label: "equivalente",
      },
      {
        originEditionId: "11111111-1111-4111-8111-111111111112",
        destinationEditionId: "22222222-2222-4222-8222-222222222222",
        label: "parcial",
      },
      {
        originEditionId: "11111111-1111-4111-8111-111111111113",
        destinationEditionId: "22222222-2222-4222-8222-222222222223",
        label: "no",
      },
    ]);
  });

  it("rejects wrong headers, extra columns, invalid labels, and duplicates", () => {
    expect(() =>
      parsePublicEvaluationCsv("origin_id,dest_id,label\naa,bb,no\n"),
    ).toThrow(EvaluationDatasetError);

    expect(() =>
      parsePublicEvaluationCsv(
        "origin_edition_id,destination_edition_id,label\ned-1,ed-2,equivalente,extra-note\n",
      ),
    ).toThrow("expected exactly 3 columns");

    expect(() =>
      parsePublicEvaluationCsv(
        "origin_edition_id,destination_edition_id,label\ned-1,ed-2,convalidada\n",
      ),
    ).toThrow("equivalente, parcial, no");

    expect(() =>
      parsePublicEvaluationCsv(
        "origin_edition_id,destination_edition_id,label\ned-1,ed-2,equivalente\ned-1,ed-2,parcial\n",
      ),
    ).toThrow("duplicate pair");
  });

  it("rejects free text, URLs, and PII patterns in edition identifiers", () => {
    expect(() =>
      parsePublicEvaluationCsv(
        "origin_edition_id,destination_edition_id,label\nstudent@example.test,ed-2,no\n",
      ),
    ).toThrow(EvaluationDatasetError);

    expect(() =>
      parsePublicEvaluationCsv(
        "origin_edition_id,destination_edition_id,label\nhttps://example.test/tok,ed-2,no\n",
      ),
    ).toThrow(EvaluationDatasetError);
  });
});

describe("parseEvaluationSuiteJson (I2-11)", () => {
  it("rejects invalid JSON, empty suites, and duplicate scenario IDs", () => {
    expect(() => parseEvaluationSuiteJson("{not-json")).toThrow("valid JSON");
    expect(() =>
      parseEvaluationSuiteJson(JSON.stringify({ scenarios: [] })),
    ).toThrow(EvaluationDatasetError);

    const scenario = {
      id: "dup-1",
      originEditions: [],
      destinationEditions: [],
      fragments: [],
      rules: [],
      asOf: "2026-10-01",
      scope: { institutionId: "inst-1" },
      mobilityPeriod: "S1",
      studentLanguages: ["Español"],
      pairs: [
        {
          originEditionId: "ed-1",
          destinationEditionId: "ed-2",
          label: "no",
        },
      ],
    };
    expect(() =>
      parseEvaluationSuiteJson(
        JSON.stringify({ scenarios: [scenario, scenario] }),
      ),
    ).toThrow("Duplicate scenario id");
  });
});
