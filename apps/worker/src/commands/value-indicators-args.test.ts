import { InvalidValueIndicatorsOptionsError } from "@ea/mobility";
import { describe, expect, it } from "vitest";
import { parseValueIndicatorsArgs } from "./value-indicators-args.ts";

describe("parseValueIndicatorsArgs", () => {
  it("returns null filters and direct mode by default", () => {
    expect(parseValueIndicatorsArgs([])).toEqual({
      academicYear: null,
      minGroupSize: null,
      enqueue: false,
    });
  });

  it("parses --academic-year, --min-group-size, --enqueue and leading --", () => {
    expect(
      parseValueIndicatorsArgs([
        "--",
        "--academic-year",
        "2026-27",
        "--min-group-size",
        "7",
        "--enqueue",
      ]),
    ).toEqual({
      academicYear: "2026-27",
      minGroupSize: 7,
      enqueue: true,
    });
  });

  it("rejects min-group-size below 5, emails, invalid academic years and unknown flags", () => {
    expect(() => parseValueIndicatorsArgs(["--min-group-size", "4"])).toThrow(
      InvalidValueIndicatorsOptionsError,
    );
    expect(() => parseValueIndicatorsArgs(["--min-group-size=-5"])).toThrow(
      InvalidValueIndicatorsOptionsError,
    );
    expect(() =>
      parseValueIndicatorsArgs(["--min-group-size", "five"]),
    ).toThrow(InvalidValueIndicatorsOptionsError);
    expect(() =>
      parseValueIndicatorsArgs(["--academic-year", "student@example.test"]),
    ).toThrow(InvalidValueIndicatorsOptionsError);
    expect(() =>
      parseValueIndicatorsArgs(["--academic-year", "2026-28"]),
    ).toThrow(InvalidValueIndicatorsOptionsError);
    expect(() => parseValueIndicatorsArgs(["--email", "a@b.test"])).toThrow();
    expect(() => parseValueIndicatorsArgs(["positional"])).toThrow();
  });
});
