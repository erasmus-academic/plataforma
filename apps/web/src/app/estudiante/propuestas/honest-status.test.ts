import { describe, expect, it } from "vitest";
import {
  analysisIdsOf,
  honestStatus,
  withHonestStatuses,
} from "./honest-status";

const analyses = new Map([
  [
    "a1",
    {
      id: "a1",
      isPartial: false,
      blocks: [
        { id: "b-rec", status: "recomendada" as const },
        { id: "b-cond", status: "condicional" as const },
      ],
    },
  ],
  [
    "a-partial",
    {
      id: "a-partial",
      isPartial: true,
      blocks: [{ id: "b-p", status: "recomendada" as const }],
    },
  ],
]);

describe("honest block statuses (M6-11, decision 4)", () => {
  it("keeps the engine's status of the same block", () => {
    expect(honestStatus({ id: "b-rec", analysisId: "a1" }, analyses)).toBe(
      "recomendada",
    );
    expect(honestStatus({ id: "b-cond", analysisId: "a1" }, analyses)).toBe(
      "condicional",
    );
  });

  it("never lets a block be more than the engine said", () => {
    // By hand, unknown analysis, unknown block or AI off: not evaluated.
    expect(honestStatus({ id: "x", analysisId: null }, analyses)).toBe(
      "sin_evaluar",
    );
    expect(honestStatus({ id: "b-rec", analysisId: "gone" }, analyses)).toBe(
      "sin_evaluar",
    );
    expect(honestStatus({ id: "other", analysisId: "a1" }, analyses)).toBe(
      "sin_evaluar",
    );
    expect(honestStatus({ id: "b-p", analysisId: "a-partial" }, analyses)).toBe(
      "sin_evaluar",
    );
  });

  it("rewrites the statuses a request asks for", () => {
    const body = {
      title: "T",
      blocks: [
        { id: "b-cond", analysisId: "a1", status: "recomendada" },
        { id: "manual", analysisId: null, status: "recomendada" },
        "not a block",
      ],
    };
    expect(withHonestStatuses(body, analyses)).toEqual({
      title: "T",
      blocks: [
        { id: "b-cond", analysisId: "a1", status: "condicional" },
        { id: "manual", analysisId: null, status: "sin_evaluar" },
        "not a block",
      ],
    });
    expect(analysisIdsOf(body)).toEqual(["a1"]);
    // Bodies without blocks pass through for the validation to answer.
    expect(withHonestStatuses(null, analyses)).toBeNull();
    expect(withHonestStatuses({ blocks: 3 }, analyses)).toEqual({ blocks: 3 });
    expect(analysisIdsOf({ blocks: "x" })).toEqual([]);
  });
});
