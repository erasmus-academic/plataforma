import { describe, expect, it } from "vitest";
import { studentContextInput } from "./validation.ts";

const instId = "872f9363-64a8-4241-bb88-1d5891e9336b";
const degreeId = "11111111-2222-4333-8444-555555555555";
const planId = "22222222-3333-4444-8555-666666666666";
const courseA = "33333333-4444-4555-8666-777777777777";
const courseB = "44444444-5555-4666-8777-888888888888";

describe("studentContextInput validation (I2-08)", () => {
  it("accepts valid selections and deduplicates languages and origin courses", () => {
    const parsed = studentContextInput.parse({
      institutionId: instId,
      degreeId,
      studyPlanId: planId,
      planCohortId: "",
      academicYear: "2026-27",
      period: "S1",
      languages: ["Inglés", "inglés", "Alemán"],
      originCourseIds: [courseA, courseB, courseA],
    });
    expect(parsed).toEqual({
      institutionId: instId,
      degreeId,
      studyPlanId: planId,
      planCohortId: null,
      academicYear: "2026-27",
      period: "S1",
      languages: ["Inglés", "Alemán"],
      originCourseIds: [courseA, courseB],
    });
  });

  it("rejects unknown fields (no file uploads, transcripts, grades or ownership spoofing)", () => {
    const base = {
      institutionId: instId,
      degreeId,
      period: "S2" as const,
      languages: ["Inglés"],
      originCourseIds: [],
    };
    for (const extra of [
      { userId: "victim-user" },
      { ownerUserId: "victim-user" },
      { transcript: "notas.pdf" },
      { grades: [9.5] },
      { file: "base64..." },
    ]) {
      expect(studentContextInput.safeParse({ ...base, ...extra }).success).toBe(
        false,
      );
    }
  });

  it("rejects invalid period and non-consecutive academic years", () => {
    const base = {
      institutionId: instId,
      degreeId,
      period: "S1" as const,
      languages: [],
      originCourseIds: [],
    };
    expect(
      studentContextInput.safeParse({ ...base, period: "verano" }).success,
    ).toBe(false);
    expect(
      studentContextInput.safeParse({ ...base, academicYear: "2026-28" })
        .success,
    ).toBe(false);
  });
});
