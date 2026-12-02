import { describe, expect, it } from "vitest";
import { parseEvalEngineArgs } from "./eval-engine-args.ts";

describe("parseEvalEngineArgs (I2-11)", () => {
  it("returns sensible defaults when no flags are provided", () => {
    expect(parseEvalEngineArgs([])).toEqual({
      suitePath: null,
      validateCsvPath: null,
      kValues: [5, 10, 15, 20],
      primaryK: 10,
      minRecallAtK: undefined,
      maxP95LatencyMs: 120_000,
      aiDisabled: false,
      json: false,
    });
  });

  it("parses custom K values, thresholds, suite path, and json flag", () => {
    expect(
      parseEvalEngineArgs([
        "--",
        "--suite",
        "eval/pilot.json",
        "--k",
        "10,5,15,10",
        "--primary-k",
        "10",
        "--min-recall",
        "0.9",
        "--max-p95-ms",
        "60000",
        "--ai-disabled",
        "--json",
      ]),
    ).toEqual({
      suitePath: "eval/pilot.json",
      validateCsvPath: null,
      kValues: [5, 10, 15],
      primaryK: 10,
      minRecallAtK: 0.9,
      maxP95LatencyMs: 60_000,
      aiDisabled: true,
      json: true,
    });
  });

  it("rejects conflicting modes or out-of-range thresholds", () => {
    expect(() =>
      parseEvalEngineArgs(["--suite", "a.json", "--validate-csv", "b.csv"]),
    ).toThrow("not both");

    expect(() => parseEvalEngineArgs(["--min-recall", "1.5"])).toThrow(
      "between 0 and 1",
    );

    expect(() => parseEvalEngineArgs(["--k", "0"])).toThrow("positive integer");
  });
});
