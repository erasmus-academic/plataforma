import { describe, expect, it } from "vitest";
import { academicYear, canonicalCredit, creditValue } from "./validation.ts";

describe("catalog validation", () => {
  it.each(["1.1", "4.35", "99999999999999999.012345678901"])(
    "keeps the decimal %s exact",
    (value) => {
      expect(creditValue.parse(value)).toBe(value);
      expect(canonicalCredit(`00${value}00`)).toBe(value);
    },
  );
  it.each([4.35, "0.00", "-1.5", "1e2", "1,1", "NaN", "Infinity"])(
    "rejects invalid credits %s",
    (value) => expect(creditValue.safeParse(value).success).toBe(false),
  );
  it("matches the consecutive academic year constraint, including century rollover", () => {
    expect(academicYear.parse("2099-00")).toBe("2099-00");
    expect(academicYear.safeParse("2026-28").success).toBe(false);
    expect(academicYear.safeParse("26-27").success).toBe(false);
  });
});
