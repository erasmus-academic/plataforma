import { describe, expect, it } from "vitest";
import {
  computeWarningThresholdMicroEur,
  formatMicroEurToEur,
  readAiPortEnv,
} from "./env.ts";

describe("readAiPortEnv", () => {
  it("defaults to AI disabled, 0 micro-EUR budget, and 0.8 warning ratio", () => {
    expect(readAiPortEnv({})).toEqual({
      aiEnabled: false,
      monthlyBudgetMicroEur: 0,
      budgetWarningRatio: 0.8,
    });
  });

  it("treats blank strings as safe defaults", () => {
    expect(
      readAiPortEnv({
        AI_ENABLED: "  ",
        AI_MONTHLY_BUDGET_MICRO_EUR: "",
        AI_BUDGET_WARNING_RATIO: " ",
      }),
    ).toEqual({
      aiEnabled: false,
      monthlyBudgetMicroEur: 0,
      budgetWarningRatio: 0.8,
    });
  });

  it("parses valid configuration values", () => {
    expect(
      readAiPortEnv({
        AI_ENABLED: "true",
        AI_MONTHLY_BUDGET_MICRO_EUR: "5000000",
        AI_BUDGET_WARNING_RATIO: "0.75",
      }),
    ).toEqual({
      aiEnabled: true,
      monthlyBudgetMicroEur: 5_000_000,
      budgetWarningRatio: 0.75,
    });

    expect(
      readAiPortEnv({
        AI_ENABLED: "FALSE",
        AI_MONTHLY_BUDGET_MICRO_EUR: "0",
        AI_BUDGET_WARNING_RATIO: "1",
      }),
    ).toEqual({
      aiEnabled: false,
      monthlyBudgetMicroEur: 0,
      budgetWarningRatio: 1,
    });
  });

  it("fails closed on invalid AI_ENABLED values", () => {
    for (const invalid of ["1", "yes", "on", "truthy"]) {
      expect(() => readAiPortEnv({ AI_ENABLED: invalid })).toThrow();
    }
  });

  it("rejects floats, negative numbers, and non-integers for AI_MONTHLY_BUDGET_MICRO_EUR", () => {
    for (const invalid of ["-1", "10.5", "1e6", "abc", "9999999999999999999"]) {
      expect(() =>
        readAiPortEnv({ AI_MONTHLY_BUDGET_MICRO_EUR: invalid }),
      ).toThrow();
    }
  });

  it("rejects out-of-range AI_BUDGET_WARNING_RATIO values", () => {
    for (const invalid of ["0", "-0.1", "1.01", "2", "NaN", "abc"]) {
      expect(() =>
        readAiPortEnv({ AI_BUDGET_WARNING_RATIO: invalid }),
      ).toThrow();
    }
  });
});

describe("micro-euro integer formatting and threshold", () => {
  it("computes warning thresholds with exact integer arithmetic", () => {
    expect(computeWarningThresholdMicroEur(0, 0.8)).toBe(0);
    expect(computeWarningThresholdMicroEur(1_000_000, 0.8)).toBe(800_000);
    expect(computeWarningThresholdMicroEur(2_500_000, 0.75)).toBe(1_875_000);
    expect(computeWarningThresholdMicroEur(1_000, 1)).toBe(1_000);
  });

  it("formats micro-euros to exact euro decimals without float drift", () => {
    expect(formatMicroEurToEur(0)).toBe("0,00");
    expect(formatMicroEurToEur(1)).toBe("0,000001");
    expect(formatMicroEurToEur(12_345)).toBe("0,012345");
    expect(formatMicroEurToEur(1_500_000)).toBe("1,50");
    expect(formatMicroEurToEur(20_000_000)).toBe("20,00");
    expect(
      formatMicroEurToEur(1_234_500, {
        decimalSeparator: ".",
        minFractionDigits: 2,
      }),
    ).toBe("1.2345");
  });

  it("rejects negative or non-integer micro-euro amounts", () => {
    expect(() => formatMicroEurToEur(-1)).toThrow(RangeError);
    expect(() => formatMicroEurToEur(1.5)).toThrow(RangeError);
    expect(() => computeWarningThresholdMicroEur(-5, 0.8)).toThrow(RangeError);
  });
});
