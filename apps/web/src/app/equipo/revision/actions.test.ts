import { CatalogError, publishReviewedCapture } from "@ea/catalog";
import { type ActiveMembership, type Actor, getActor } from "@ea/identity";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publishReview } from "./actions.ts";

vi.mock("@ea/catalog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ea/catalog")>()),
  publishReviewedCapture: vi.fn(),
}));
vi.mock("@ea/identity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ea/identity")>()),
  getActor: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  forbidden: () => {
    throw new Error("forbidden");
  },
}));

const captureId = "20c5aeb0-bb67-4c94-b3ad-8c82ced87602";
const extractionId = "20c5aeb0-bb67-4c94-b3ad-8c82ced87603";
const planA = "20c5aeb0-bb67-4c94-b3ad-8c82ced87604";
const planB = "20c5aeb0-bb67-4c94-b3ad-8c82ced87605";
const team: ActiveMembership = {
  role: "team",
  scopeType: "global",
  scopeId: null,
  validFrom: new Date(0),
  validUntil: null,
  revokedAt: null,
};
const reviewer = {
  kind: "user",
  userId: "synthetic-reviewer",
  mfaEnabled: true,
  memberships: [team],
} satisfies Actor;

function reviewForm(studyPlanIds: string[] = []) {
  const form = new FormData();
  form.set("academicYear", "2026-27");
  form.set("period", "S1");
  for (const id of studyPlanIds) form.append("studyPlanId", id);
  return form;
}

describe("publishReview", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getActor).mockResolvedValue(reviewer);
  });

  it.each([
    [{ kind: "visitor" }, "redirect:/entrar?siguiente=%2Fequipo%2Frevision"],
    [{ ...reviewer, memberships: [{ ...team, role: "student" }] }, "forbidden"],
    [{ ...reviewer, memberships: [] }, "forbidden"],
    [
      {
        ...reviewer,
        memberships: [
          { ...team, scopeType: "institution", scopeId: "synthetic-issuer" },
        ],
      },
      "forbidden",
    ],
    [
      { ...reviewer, mfaEnabled: false },
      "redirect:/cuenta/seguridad?motivo=equipo",
    ],
  ] satisfies [Actor, string][])(
    "checks central authorization before publishing (%#)",
    async (actor, error) => {
      vi.mocked(getActor).mockResolvedValue(actor);
      await expect(
        publishReview(
          captureId,
          extractionId,
          null,
          reviewForm([planA, planB]),
        ),
      ).rejects.toThrow(error);
      expect(publishReviewedCapture).not.toHaveBeenCalled();
    },
  );

  it.each([{ studyPlanIds: [planA, planB] }, { studyPlanIds: [] }])(
    "passes exactly the selected plan UUIDs in one publication",
    async ({ studyPlanIds }) => {
      const previous = { error: "invalid" } as const;
      const form = reviewForm(studyPlanIds);
      form.append("$ACTION_REF_0", "$ACTION_0:0");
      vi.mocked(publishReviewedCapture).mockResolvedValue({
        changed: true,
      } as Awaited<ReturnType<typeof publishReviewedCapture>>);
      await expect(
        publishReview(captureId, extractionId, previous, form),
      ).rejects.toThrow(
        `redirect:/equipo/revision?captura=${captureId}&resultado=published`,
      );
      expect(publishReviewedCapture).toHaveBeenCalledExactlyOnceWith(
        {
          captureId,
          extractionId,
          academicYear: "2026-27",
          periodNormalized: "S1",
          studyPlanIds,
        },
        reviewer.userId,
      );
    },
  );

  it.each([
    ["academicYear", "2026-27"],
    ["period", "S1"],
    ["studyPlanId", ""],
    ["studyPlanId", "invalid"],
    ["studyPlanId", new File([planA], "plan.txt")],
    ["studyPlanIds", planA],
    ["institutionId", planB],
  ] as const)(
    "rejects malformed or repeated form entries (%#)",
    async (key, value) => {
      const form = reviewForm([planA]);
      form.append(key, value);
      await expect(
        publishReview(captureId, extractionId, null, form),
      ).resolves.toEqual({ error: "invalid" });
      expect(publishReviewedCapture).not.toHaveBeenCalled();
    },
  );

  it("returns the plan error without exposing the institution or selection", async () => {
    vi.mocked(publishReviewedCapture).mockRejectedValue(
      new CatalogError("plan_issuer_mismatch"),
    );
    await expect(
      publishReview(captureId, extractionId, null, reviewForm([planA, planB])),
    ).resolves.toEqual({ error: "plan" });
  });
});
