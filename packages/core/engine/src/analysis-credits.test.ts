import { describe, expect, it } from "vitest";
import {
  compareExactCredits,
  ExactCreditError,
  formatExactDecimalUnits,
  parseExactDecimalUnits,
  sumEditionCredits,
  sumExactCredits,
} from "./analysis-credits.ts";

describe("analysis-credits (exact BigInt decimal arithmetic)", () => {
  it("sums tricky decimals without IEEE-754 float drift", () => {
    // 0.1 + 0.2 === 0.30000000000000004 in JS floats; BigInt stays exact.
    expect(sumExactCredits(["0.1", "0.2"])).toBe("0.3");
    expect(sumExactCredits(["1.1", "4.35"])).toBe("5.45");
    expect(sumExactCredits(["1.1", "4.35", "0.55"])).toBe("6");
    expect(sumExactCredits(["3", "3"])).toBe("6");
    expect(sumExactCredits(["4.350", "1.100"])).toBe("5.45");
    expect(sumExactCredits(["7.5", "7.5"])).toBe("15");
    expect(sumExactCredits([])).toBe("0");
  });

  it("preserves full 18-digit decimal precision", () => {
    expect(
      sumExactCredits(["4.350000000000000001", "1.649999999999999999"]),
    ).toBe("6");
    expect(
      compareExactCredits("4.35", "4.350000000000000001"),
    ).toBe(-1);
    expect(compareExactCredits("4.350", "4.35")).toBe(0);
    expect(compareExactCredits("6.1", "6")).toBe(1);
  });

  it("rejects malformed, negative, or scientific-notation values", () => {
    for (const invalid of ["", "-1", "1e2", "NaN", "3,5", "01", ".5", "5."]) {
      expect(() => parseExactDecimalUnits(invalid)).toThrow(ExactCreditError);
    }
    expect(() => formatExactDecimalUnits(-1n)).toThrow(ExactCreditError);
  });

  it("sums editions by credit system and flags mixed systems without implicit conversion", () => {
    const homogeneous = sumEditionCredits([
      { creditsValue: "4.35", creditsSystem: "ECTS" },
      { creditsValue: "1.65", creditsSystem: "ECTS" },
    ]);
    expect(homogeneous).toEqual({
      total: "6",
      system: "ECTS",
      mixedSystems: false,
      systems: ["ECTS"],
    });

    const mixed = sumEditionCredits([
      { creditsValue: "3", creditsSystem: "ECTS" },
      { creditsValue: "3", creditsSystem: "hp" },
    ]);
    expect(mixed).toEqual({
      total: "6",
      system: "mixed",
      mixedSystems: true,
      systems: ["ECTS", "hp"],
    });

    expect(() => sumEditionCredits([])).toThrow(ExactCreditError);
  });
});
