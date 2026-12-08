import type { MobilityPeriod } from "@ea/mobility";
import { formatAcademicYear } from "./hero";
import type { Decimal, StudentHome } from "./types";

/**
 * Block 0 of the student home, «Empieza aquí» (ficha, section 5.0): the three
 * steps before there is anything to compare. It only shows while the home is
 * not under way; afterwards the balance and the matrix take its place.
 */

export type StepStatus = "hecho" | "siguiente" | "pendiente";

export type StartStep =
  | {
      key: "contexto";
      status: StepStatus;
      href: string;
      /** What the student already chose; null until the context exists. */
      summary: {
        institution: string | null;
        degree: string | null;
        academicYear: string | null;
        period: MobilityPeriod;
      } | null;
    }
  | {
      key: "asignaturas";
      status: StepStatus;
      href: string;
      courses: number;
      /** Only when every chosen course has credits in the same system. */
      credits: { total: Decimal; system: string } | null;
    }
  | { key: "destinos"; status: StepStatus; href: string };

export const START_HREF = {
  contexto: "/estudiante/contexto",
  asignaturas: "/estudiante/contexto#asignaturas",
  destinos: "/estudiante/comparar",
} as const;

export function startSteps(home: StudentHome): StartStep[] | null {
  if (home.state === "en_marcha") return null;
  const done = {
    contexto: home.context !== null,
    asignaturas: (home.origin?.courses.length ?? 0) > 0,
    // Never done here: with destinations and courses the home is under way.
    destinos: false,
  };
  const next =
    (["contexto", "asignaturas", "destinos"] as const).find(
      (key) => !done[key],
    ) ?? "destinos";
  const status = (key: keyof typeof done): StepStatus =>
    done[key] ? "hecho" : key === next ? "siguiente" : "pendiente";

  const context = home.context;
  const courses = home.origin?.courses ?? [];
  const everyCourseHasCredits = courses.every((c) => c.credits !== null);
  return [
    {
      key: "contexto",
      status: status("contexto"),
      href: START_HREF.contexto,
      summary: context
        ? {
            institution: context.institutionName,
            degree: context.degreeName,
            academicYear: context.academicYear
              ? formatAcademicYear(context.academicYear)
              : null,
            period: context.period,
          }
        : null,
    },
    {
      key: "asignaturas",
      status: status("asignaturas"),
      href: START_HREF.asignaturas,
      courses: courses.length,
      credits:
        courses.length > 0 &&
        everyCourseHasCredits &&
        home.origin?.creditsSystem
          ? {
              total: home.origin.creditsTotal,
              system: home.origin.creditsSystem,
            }
          : null,
    },
    { key: "destinos", status: status("destinos"), href: START_HREF.destinos },
  ];
}
