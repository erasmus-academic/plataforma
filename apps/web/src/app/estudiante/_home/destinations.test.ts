import { describe, expect, it } from "vitest";
import {
  balanceFor,
  destinationTabs,
  exactDifference,
  formatBalanceCredits,
} from "./destinations";
import type { HomeDestination, StudentHome } from "./types";

const completed = (
  over: Partial<NonNullable<HomeDestination["analysis"]>>,
) => ({
  id: "a",
  status: "completed" as const,
  isPartial: false,
  completedAt: "2026-12-01T10:00:00.000Z",
  ...over,
});

const totals = {
  recomendada: "18",
  condicional: "6",
  sinEvaluar: "0",
  sinBloque: "6",
  destino: "27",
  system: "ECTS",
};

const destination = (
  id: string,
  analysis: HomeDestination["analysis"],
  withTotals = true,
): HomeDestination => ({
  institutionId: id,
  code: id.toUpperCase(),
  name: `Destino ${id}`,
  country: "IT",
  coverage: "parcial",
  analysis,
  totals: withTotals ? totals : null,
});

function home(destinations: HomeDestination[], focus = "bo"): StudentHome {
  return {
    asOf: "2026-12-06",
    state: "en_marcha",
    context: null,
    origin: { courses: [], creditsTotal: "30", creditsSystem: "ECTS" },
    nextStep: { rule: "anadir_destinos" },
    alerts: [],
    destinations,
    focus: { destinationId: focus, courseId: null },
    matrix: [],
    evidence: null,
    proposal: null,
    deadlines: [],
  };
}

describe("destinationTabs", () => {
  it("shows one metric per analysis state and marks the focus", () => {
    const tabs = destinationTabs(
      home([
        destination("bo", completed({})),
        destination("br", completed({ status: "needs_review" })),
        destination("lo", completed({ status: "running" }), false),
        destination("dr", null, false),
        destination("pa", completed({ isPartial: true })),
        destination("fa", completed({ status: "failed" }), false),
      ]),
    );
    expect(tabs.map((t) => [t.id, t.current, t.metric])).toEqual([
      [
        "bo",
        true,
        { kind: "resultado", recommended: "18", total: "30", review: false },
      ],
      [
        "br",
        false,
        { kind: "resultado", recommended: "18", total: "30", review: true },
      ],
      ["lo", false, { kind: "analizando" }],
      ["dr", false, { kind: "sin_analisis" }],
      ["pa", false, { kind: "parcial" }],
      ["fa", false, { kind: "fallido" }],
    ]);
    expect(tabs[1]?.href).toBe("/estudiante?destino=br");
  });
});

describe("balanceFor", () => {
  it("keeps conditional, not evaluated and uncovered credits apart", () => {
    const balance = balanceFor(
      home(
        [
          destination("bo", completed({})),
          {
            ...destination("x", completed({})),
            institutionId: "x",
            totals: { ...totals, sinEvaluar: "0.5" },
          },
        ],
        "x",
      ),
    );
    expect(balance).toMatchObject({
      kind: "resultado",
      origin: "30",
      destinationCredits: "27",
      difference: { sign: "negative", value: "3" },
      partial: false,
    });
    if (balance?.kind !== "resultado") throw new Error("unexpected");
    expect(balance.segments.map((s) => [s.kind, s.credits])).toEqual([
      ["recomendada", "18"],
      ["condicional", "6"],
      ["sin_evaluar", "0.5"],
      ["sin_cubrir", "6"],
    ]);
  });

  it("drops empty segments and reports the states without a result", () => {
    const zero = balanceFor(
      home([
        {
          ...destination("bo", completed({})),
          totals: { ...totals, condicional: "0", sinBloque: "0.00" },
        },
      ]),
    );
    if (zero?.kind !== "resultado") throw new Error("unexpected");
    expect(zero.segments.map((s) => s.kind)).toEqual(["recomendada"]);

    expect(
      balanceFor(home([destination("bo", completed({ status: "queued" }))]))
        ?.kind,
    ).toBe("analizando");
    expect(
      balanceFor(home([destination("bo", completed({ status: "failed" }))]))
        ?.kind,
    ).toBe("fallido");
    expect(balanceFor(home([destination("bo", null, false)]))).toEqual({
      kind: "sin_analisis",
      destination: "Destino bo",
      coverage: "parcial",
    });
    expect(balanceFor(home([], "bo"))).toBeNull();
  });
});

describe("exact credit figures", () => {
  it("subtracts without floats and keeps one decimal on screen", () => {
    expect(exactDifference("27", "30")).toEqual({
      sign: "negative",
      value: "3",
    });
    expect(exactDifference("30.1", "30")).toEqual({
      sign: "positive",
      value: "0.1",
    });
    expect(exactDifference("30.0", "30")).toEqual({ sign: "zero", value: "0" });
    expect(formatBalanceCredits("30")).toBe("30,0");
    expect(formatBalanceCredits("6.50")).toBe("6,5");
  });
});
