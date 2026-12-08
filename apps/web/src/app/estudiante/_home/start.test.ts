import { describe, expect, it } from "vitest";
import { startSteps } from "./start";
import type { OriginCourse, StudentHome } from "./types";

const course = (id: string, credits: string | null = "6"): OriginCourse => ({
  courseId: id,
  editionId: `e-${id}`,
  code: id,
  title: id,
  credits,
  creditsSystem: credits ? "ECTS" : null,
});

const CONTEXT: NonNullable<StudentHome["context"]> = {
  institutionName: "Universidad Autónoma de Madrid (demostración)",
  degreeName: "Grado en Ingeniería Informática",
  academicYear: "2026-27",
  period: "S2",
  languages: ["Inglés"],
};

function home(over: Partial<StudentHome>): StudentHome {
  return {
    asOf: "2026-12-08",
    state: "sin_contexto",
    context: null,
    origin: null,
    nextStep: { rule: "completar_contexto" },
    alerts: [],
    destinations: [],
    focus: { destinationId: null, courseId: null },
    matrix: [],
    evidence: null,
    proposal: null,
    deadlines: [],
    lastVisitSince: null,
    ...over,
  };
}

const statuses = (h: StudentHome) =>
  startSteps(h)?.map((s) => `${s.key}:${s.status}`);

describe("startSteps", () => {
  it("starts with the context and leaves the rest pending", () => {
    expect(statuses(home({}))).toEqual([
      "contexto:siguiente",
      "asignaturas:pendiente",
      "destinos:pendiente",
    ]);
    expect(startSteps(home({}))?.[0]).toMatchObject({ summary: null });
  });

  it("summarises the context once it exists", () => {
    const h = home({
      state: "sin_asignaturas",
      context: CONTEXT,
      origin: { courses: [], creditsTotal: "0", creditsSystem: null },
    });
    expect(statuses(h)).toEqual([
      "contexto:hecho",
      "asignaturas:siguiente",
      "destinos:pendiente",
    ]);
    expect(startSteps(h)?.[0]).toMatchObject({
      href: "/estudiante/contexto",
      summary: {
        institution: CONTEXT.institutionName,
        degree: CONTEXT.degreeName,
        academicYear: "2026/27",
        period: "S2",
      },
    });
    expect(startSteps(h)?.[1]).toMatchObject({
      href: "/estudiante/contexto#asignaturas",
      courses: 0,
      credits: null,
    });
  });

  it("counts the chosen courses and their credits", () => {
    const h = home({
      state: "sin_destinos",
      context: CONTEXT,
      origin: {
        courses: [course("a"), course("b")],
        creditsTotal: "12",
        creditsSystem: "ECTS",
      },
    });
    expect(statuses(h)).toEqual([
      "contexto:hecho",
      "asignaturas:hecho",
      "destinos:siguiente",
    ]);
    expect(startSteps(h)?.[1]).toMatchObject({
      courses: 2,
      credits: { total: "12", system: "ECTS" },
    });
    expect(startSteps(h)?.[2]).toMatchObject({ href: "/estudiante/comparar" });
  });

  it("does not give a total when a course has no credits", () => {
    const h = home({
      state: "sin_destinos",
      context: CONTEXT,
      origin: {
        courses: [course("a"), course("b", null)],
        creditsTotal: "6",
        creditsSystem: "ECTS",
      },
    });
    expect(startSteps(h)?.[1]).toMatchObject({ courses: 2, credits: null });
  });

  it("is hidden once the home is under way", () => {
    expect(startSteps(home({ state: "en_marcha" }))).toBeNull();
  });
});
