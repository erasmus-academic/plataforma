import { getDb } from "@ea/db";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { publishReviewedCapture } from "./review-publication.ts";

vi.mock("@ea/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ea/db")>()),
  getDb: vi.fn(),
}));

const planId = "20c5aeb0-bb67-4c94-b3ad-8c82ced87604";
const input = {
  captureId: "20c5aeb0-bb67-4c94-b3ad-8c82ced87602",
  extractionId: "20c5aeb0-bb67-4c94-b3ad-8c82ced87603",
  academicYear: "2026-27",
  periodNormalized: "S1",
} as const;

describe("publishReviewedCapture input", () => {
  it.each([
    { studyPlanIds: [planId, planId] },
    { studyPlanIds: [planId, planId.toUpperCase()] },
    { studyPlanIds: [planId, ""] },
    { studyPlanIds: planId },
    { studyPlanId: planId, studyPlanIds: [] },
    { institutionId: planId, studyPlanIds: [] },
    { academicYear: "2026-28", studyPlanIds: [] },
    { periodNormalized: "other", studyPlanIds: [] },
  ])(
    "rejects malformed selections before opening a transaction (%#)",
    async (fields) => {
      await expect(
        publishReviewedCapture(
          { ...input, ...fields } as Parameters<
            typeof publishReviewedCapture
          >[0],
          "synthetic-reviewer",
        ),
      ).rejects.toBeInstanceOf(ZodError);
      expect(getDb).not.toHaveBeenCalled();
    },
  );
});
