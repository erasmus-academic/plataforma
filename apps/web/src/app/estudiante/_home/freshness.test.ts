import { describe, expect, it } from "vitest";
import { ageOf, formatAge } from "./freshness";

const now = new Date("2026-12-08T12:00:00.000Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

describe("ageOf", () => {
  it("picks the largest whole unit", () => {
    expect(ageOf(ago(20_000), now)).toEqual({ kind: "ahora" });
    expect(ageOf(ago(5 * 60_000), now)).toEqual({
      kind: "relativa",
      value: -5,
      unit: "minute",
    });
    expect(ageOf(ago(2.5 * 3_600_000), now)).toMatchObject({
      value: -2,
      unit: "hour",
    });
    expect(ageOf(ago(3 * 86_400_000), now)).toMatchObject({
      value: -3,
      unit: "day",
    });
    expect(ageOf(ago(70 * 86_400_000), now)).toMatchObject({
      value: -2,
      unit: "month",
    });
    expect(ageOf(ago(800 * 86_400_000), now)).toMatchObject({
      value: -2,
      unit: "year",
    });
  });

  it("reads a date slightly in the future as now and ignores bad dates", () => {
    expect(ageOf(new Date(now.getTime() + 5_000).toISOString(), now)).toEqual({
      kind: "ahora",
    });
    expect(ageOf("not a date", now)).toBeNull();
  });
});

describe("formatAge", () => {
  it("speaks Spanish through Intl", () => {
    expect(formatAge(ageOf(ago(2 * 3_600_000), now))).toBe("hace 2 horas");
    expect(formatAge(ageOf(ago(86_400_000), now))).toBe("ayer");
    expect(formatAge({ kind: "ahora" })).toBeNull();
    expect(formatAge(null)).toBeNull();
  });
});
