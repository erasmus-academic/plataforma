import { describe, expect, it } from "vitest";
import {
  destinationInterestAddInput,
  destinationInterestUpdateInput,
  interestIdSchema,
  studentContextInput,
} from "./validation.ts";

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

describe("destinationInterest validation (I3-03)", () => {
  const destInstId = "55555555-6666-4777-8888-999999999999";
  const offerId = "66666666-7777-4888-8999-aaaaaaaaaaaa";

  it("accepts minimal and full add payloads and normalizes blank optional strings", () => {
    expect(
      destinationInterestAddInput.parse({
        destinationInstitutionId: destInstId,
      }),
    ).toEqual({
      destinationInstitutionId: destInstId,
      offerId: null,
      priority: null,
      notes: null,
    });

    expect(
      destinationInterestAddInput.parse({
        destinationInstitutionId: destInstId,
        offerId,
        priority: 1,
        notes: "  Buena oferta en inglés  ",
      }),
    ).toEqual({
      destinationInstitutionId: destInstId,
      offerId,
      priority: 1,
      notes: "Buena oferta en inglés",
    });

    expect(
      destinationInterestAddInput.parse({
        destinationInstitutionId: destInstId,
        offerId: "   ",
        priority: null,
        notes: "   ",
      }),
    ).toEqual({
      destinationInstitutionId: destInstId,
      offerId: null,
      priority: null,
      notes: null,
    });
  });

  it("rejects unknown, ownership-spoofing, origin-spoofing and dossier fields on add", () => {
    const base = { destinationInstitutionId: destInstId };
    for (const extra of [
      { files: ["expediente.pdf"] },
      { file: "base64..." },
      { grades: [9.2] },
      { expediente: "notas" },
      { transcript: "notas.pdf" },
      { ownerUserId: "victim-user" },
      { userId: "victim-user" },
      { originInstitutionId: instId },
      { id: offerId },
    ]) {
      expect(
        destinationInterestAddInput.safeParse({ ...base, ...extra }).success,
      ).toBe(false);
    }
  });

  it("rejects non-positive, fractional or non-numeric priorities and overlong notes on add", () => {
    const base = { destinationInstitutionId: destInstId };
    for (const badPriority of [0, -1, 1.5, 1001, "1", Number.NaN]) {
      expect(
        destinationInterestAddInput.safeParse({
          ...base,
          priority: badPriority,
        }).success,
      ).toBe(false);
    }
    expect(
      destinationInterestAddInput.safeParse({
        ...base,
        notes: "x".repeat(1001),
      }).success,
    ).toBe(false);
    expect(
      destinationInterestAddInput.safeParse({
        destinationInstitutionId: "not-a-uuid",
      }).success,
    ).toBe(false);
  });

  it("supports partial updates and explicit null/blank clearing on update", () => {
    expect(destinationInterestUpdateInput.parse({ priority: 2 })).toEqual({
      priority: 2,
    });
    expect(destinationInterestUpdateInput.parse({ notes: "" })).toEqual({
      notes: null,
    });
    expect(destinationInterestUpdateInput.parse({ offerId: null })).toEqual({
      offerId: null,
    });
    expect(
      destinationInterestUpdateInput.parse({
        offerId,
        priority: null,
        notes: "  Revisar plazos  ",
      }),
    ).toEqual({
      offerId,
      priority: null,
      notes: "Revisar plazos",
    });
  });

  it("rejects empty updates, immutable fields and unknown/dossier fields on update", () => {
    expect(destinationInterestUpdateInput.safeParse({}).success).toBe(false);
    for (const bad of [
      { destinationInstitutionId: destInstId },
      { originInstitutionId: instId },
      { ownerUserId: "victim-user" },
      { userId: "victim-user" },
      { files: [] },
      { grades: [8] },
      { expediente: "doc" },
      { priority: 0 },
      { priority: -3 },
      { priority: 2.5 },
      { notes: "a".repeat(1001) },
    ]) {
      expect(destinationInterestUpdateInput.safeParse(bad).success).toBe(false);
    }
  });

  it("validates interest IDs strictly as UUIDs", () => {
    expect(interestIdSchema.safeParse(destInstId).success).toBe(true);
    expect(interestIdSchema.safeParse("not-a-uuid").success).toBe(false);
  });
});
