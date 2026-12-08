import type { EditionSnapshotRecord } from "@ea/catalog";
import { type AnalysisDetailRecord, sumEditionCredits } from "@ea/engine";
import type { StudentContextRecord } from "@ea/mobility";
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
      /** Exact credits when block editions cover the full origin selection. */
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

type BlockEdition = Pick<
  EditionSnapshotRecord,
  | "editionId"
  | "courseId"
  | "institutionId"
  | "academicYear"
  | "creditsValue"
  | "creditsSystem"
  | "status"
  | "publishedAt"
>;

export type MotorHeaderInput = {
  analysis: AnalysisDetailRecord;
  destination: { id: string; name: string; code: string | null } | null;
  editions: readonly BlockEdition[];
  originContext: Pick<
    StudentContextRecord,
    "id" | "institutionId" | "originCourseIds" | "updatedAt"
  > | null;
  draftId: string | null;
};

/** The context proves which courses were selected; only block edition IDs prove their historical credits. */
function verifiedOriginTotal({
  analysis,
  originContext,
  editions,
}: MotorHeaderInput) {
  if (
    !originContext ||
    originContext.id !== analysis.contextId ||
    originContext.institutionId !== analysis.originInstitutionId ||
    originContext.updatedAt >= analysis.createdAt
  )
    return null;

  const remaining = new Set(originContext.originCourseIds);
  const snapshots = new Map(editions.map((e) => [e.editionId, e]));
  const originIds = new Set(
    analysis.blocks.flatMap((b) => b.originCourseEditionIds),
  );
  const origins: BlockEdition[] = [];
  for (const id of originIds) {
    const edition = snapshots.get(id);
    if (
      !edition ||
      edition.institutionId !== analysis.originInstitutionId ||
      edition.status !== "published" ||
      !edition.publishedAt ||
      edition.publishedAt > analysis.createdAt ||
      !edition.creditsValue.trim() ||
      !edition.creditsSystem.trim() ||
      !remaining.delete(edition.courseId)
    )
      return null;
    origins.push(edition);
  }
  if (remaining.size || !origins.length) return null;
  const { total, system, mixedSystems } = sumEditionCredits(origins);
  return mixedSystems ? null : { credits: total, system };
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
        .map((e) => formatAcademicYear(e.academicYear)),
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
            total: verifiedOriginTotal(input),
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
