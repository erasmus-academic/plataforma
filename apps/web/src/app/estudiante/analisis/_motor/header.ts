import { type AnalysisDetailRecord, sumExactCredits } from "@ea/engine";
import { formatAcademicYear } from "../../_home/hero";

/**
 * Header of the Motor (M6-09, ficha section 2, canvas `Motor.dc.html`): the
 * route, the headline about the destination, what the analysis rests on and
 * the two actions. Pure: everything comes from records the page already read
 * and authorised; nothing is shown without a datum behind it.
 */

export type MotorHeadline =
  | {
      kind: "resultado";
      destination: string;
      blocks: number;
      /** Origin credits of the student's context, when all share a system. */
      total: { credits: string; system: string } | null;
    }
  | { kind: "analizando" | "fallido"; destination: string };

export type MotorStatus =
  | { kind: "completado"; at: string | null }
  | { kind: "a_revisar"; at: string | null }
  | { kind: "en_curso" }
  | { kind: "fallido" };

export type MotorHeader = {
  route: { destination: string; code: string | null; href: string };
  headline: MotorHeadline;
  status: MotorStatus;
  /** Academic years of the guides the analysis cites, «2026/27». */
  guideYears: string[];
  /** Null while there is nothing evaluated yet. */
  ai: "activa" | "apagada" | null;
  /** Distinct sourced rules of the student's centre that were applied. */
  rules: number;
  reanalyze: { destinationId: string } | null;
  proposal: { kind: "abrir" | "crear"; href: string } | null;
};

export type MotorHeaderInput = {
  analysis: AnalysisDetailRecord;
  destination: { id: string; name: string; code: string | null } | null;
  /** Editions the blocks cite (origin and destination). */
  editions: readonly { editionId: string; academicYear: string | null }[];
  /** Credits of the student's chosen origin courses (one edition each). */
  originCredits: readonly { credits: string | null; system: string | null }[];
  /** The student's draft for this destination, if any. */
  draftId: string | null;
};

function originTotal(
  rows: MotorHeaderInput["originCredits"],
): { credits: string; system: string } | null {
  if (rows.length === 0) return null;
  const systems = new Set(rows.map((r) => r.system));
  const [system] = [...systems];
  if (systems.size !== 1 || !system || rows.some((r) => r.credits === null))
    return null;
  return {
    credits: sumExactCredits(rows.map((r) => r.credits as string)),
    system,
  };
}

export function motorHeader(input: MotorHeaderInput): MotorHeader {
  const a = input.analysis;
  const destination = input.destination?.name ?? "";
  const running = a.status === "queued" || a.status === "running";
  const evaluated = a.status === "completed" || a.status === "needs_review";

  const cited = new Set(
    a.blocks.flatMap((b) => [
      ...b.originCourseEditionIds,
      ...b.destinationCourseEditionIds,
    ]),
  );
  const guideYears = [
    ...new Set(
      input.editions
        .filter((e) => cited.has(e.editionId) && e.academicYear)
        .map((e) => formatAcademicYear(e.academicYear as string)),
    ),
  ].sort();

  const rules = new Set(
    [...a.ruleVerdicts, ...a.blocks.flatMap((b) => b.ruleVerdicts)]
      .map((v) => v.ruleId)
      .filter((id): id is string => id !== null),
  ).size;

  return {
    route: {
      destination,
      code: input.destination?.code ?? null,
      href: input.destination
        ? `/estudiante?${new URLSearchParams({ destino: input.destination.id })}`
        : "/estudiante",
    },
    headline: running
      ? { kind: "analizando", destination }
      : a.status === "failed"
        ? { kind: "fallido", destination }
        : {
            kind: "resultado",
            destination,
            blocks: a.blocks.length,
            total: originTotal(input.originCredits),
          },
    status: running
      ? { kind: "en_curso" }
      : a.status === "failed"
        ? { kind: "fallido" }
        : a.status === "needs_review"
          ? {
              kind: "a_revisar",
              at: a.reviewMarkedAt?.toISOString() ?? null,
            }
          : { kind: "completado", at: a.completedAt?.toISOString() ?? null },
    guideYears,
    ai: evaluated ? (a.isPartial ? "apagada" : "activa") : null,
    rules,
    // A new request only makes sense once this one has finished.
    reanalyze: running ? null : { destinationId: a.destinationInstitutionId },
    proposal: input.draftId
      ? { kind: "abrir", href: `/estudiante/propuestas/${input.draftId}` }
      : evaluated && a.status === "completed"
        ? {
            kind: "crear",
            href: `/estudiante/propuestas?${new URLSearchParams({ analysisId: a.id })}`,
          }
        : null,
  };
}
