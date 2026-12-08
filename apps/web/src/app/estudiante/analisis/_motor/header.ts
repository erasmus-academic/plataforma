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
      /**
       * Origin credits evaluated for this analysis, only when reliable
       * evidence proves every selected origin course and edition still matches
       * the moment of the analysis and all share one credit system.
       */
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

export type MotorHeaderOriginContext = {
  id: string;
  institutionId: string;
  originCourseIds: readonly string[];
  updatedAt: Date;
};

export type MotorHeaderOriginEdition = {
  editionId: string;
  courseId: string;
  institutionId: string;
  creditsValue: string | null;
  creditsSystem: string | null;
  publishedAt: Date | null;
};

export type MotorHeaderInput = {
  analysis: AnalysisDetailRecord;
  destination: { id: string; name: string; code: string | null } | null;
  /** Editions the blocks cite (origin and destination). */
  editions: readonly { editionId: string; academicYear: string | null }[];
  /**
   * The student's current academic context, when available. Only used if it
   * matches the analysis without later edits and every selected origin course
   * has a verified published edition from the moment of the analysis.
   */
  originContext: MotorHeaderOriginContext | null;
  /**
   * Published current editions selected for `originContext` (at most one per
   * course, using the same selector as the engine).
   */
  originEditions: readonly MotorHeaderOriginEdition[];
  /** The student's draft for this destination, if any. */
  draftId: string | null;
};

/**
 * Checks whether the student's current context can still represent the exact
 * origin selection evaluated by `analysis`. Any edit after `analysis.createdAt`,
 * a different context ID or institution, or an empty selection disqualifies it.
 */
export function canVerifyOriginContext(
  analysis: Pick<
    AnalysisDetailRecord,
    "status" | "contextId" | "originInstitutionId" | "createdAt"
  >,
  context: MotorHeaderOriginContext | null,
): context is MotorHeaderOriginContext {
  return (
    (analysis.status === "completed" || analysis.status === "needs_review") &&
    context !== null &&
    context.id === analysis.contextId &&
    context.institutionId === analysis.originInstitutionId &&
    context.updatedAt.getTime() <= analysis.createdAt.getTime() &&
    context.originCourseIds.length > 0
  );
}

/**
 * Maps selected origin edition IDs to published edition snapshots carrying
 * their publication timestamp and exact credits. Missing or non-published
 * snapshots are dropped so incomplete coverage never produces a subtotal.
 */
export function originEditionsFromSnapshots(
  selectedEditionIds: readonly string[],
  snapshots: readonly {
    editionId: string;
    courseId: string;
    institutionId: string;
    creditsValue: string | null;
    creditsSystem: string | null;
    status: string;
    publishedAt: Date | null;
  }[],
): MotorHeaderOriginEdition[] {
  const byId = new Map(snapshots.map((entry) => [entry.editionId, entry]));
  const result: MotorHeaderOriginEdition[] = [];
  for (const editionId of selectedEditionIds) {
    const snapshot = byId.get(editionId);
    if (snapshot?.status !== "published") continue;
    result.push({
      editionId: snapshot.editionId,
      courseId: snapshot.courseId,
      institutionId: snapshot.institutionId,
      creditsValue: snapshot.creditsValue,
      creditsSystem: snapshot.creditsSystem,
      publishedAt: snapshot.publishedAt,
    });
  }
  return result;
}

function verifiedOriginTotal(
  analysis: AnalysisDetailRecord,
  context: MotorHeaderOriginContext | null,
  originEditions: readonly MotorHeaderOriginEdition[],
): { credits: string; system: string } | null {
  if (!canVerifyOriginContext(analysis, context)) return null;

  const expectedCourseIds = new Set(context.originCourseIds);
  if (expectedCourseIds.size === 0) return null;

  const editionByCourseId = new Map<string, MotorHeaderOriginEdition>();
  for (const edition of originEditions) {
    if (edition.institutionId !== analysis.originInstitutionId) return null;
    if (!expectedCourseIds.has(edition.courseId)) return null;
    if (editionByCourseId.has(edition.courseId)) return null;
    editionByCourseId.set(edition.courseId, edition);
  }
  if (editionByCourseId.size !== expectedCourseIds.size) return null;

  const analysisCreatedAtMs = analysis.createdAt.getTime();
  const matchedEditionIds = new Set<string>();
  const creditValues: string[] = [];
  const systems = new Set<string>();

  for (const courseId of expectedCourseIds) {
    const edition = editionByCourseId.get(courseId);
    if (!edition) return null;
    if (
      !edition.publishedAt ||
      edition.publishedAt.getTime() > analysisCreatedAtMs
    ) {
      return null;
    }
    const creditsValue = edition.creditsValue?.trim() ?? "";
    const creditsSystem = edition.creditsSystem?.trim() ?? "";
    if (!creditsValue || !creditsSystem) return null;

    matchedEditionIds.add(edition.editionId);
    creditValues.push(creditsValue);
    systems.add(creditsSystem);
  }

  for (const block of analysis.blocks) {
    for (const editionId of block.originCourseEditionIds) {
      if (!matchedEditionIds.has(editionId)) return null;
    }
  }

  if (systems.size !== 1) return null;
  const [system] = [...systems];
  if (!system) return null;

  return {
    credits: sumExactCredits(creditValues),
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
            total: verifiedOriginTotal(
              a,
              input.originContext,
              input.originEditions,
            ),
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
