import type { AnalysisDetailRecord } from "@ea/engine";

/**
 * «Cómo ha llegado el motor a este resultado» (M6-09, block 2; ficha
 * section 2): the five steps of the canvas with figures read from the
 * analysis itself. The base layer does not store how many candidates it
 * weighed, so that step has no figure (decision 3); precedents do not exist
 * yet, so the last step only counts real changes (decision 1).
 */

export type MotorPipeline = {
  sources: { guides: number; rules: number; fragments: number };
  rules: { checks: number; warnings: number };
  reading:
    | { kind: "activa"; citations: number; withoutBlock: number }
    | { kind: "apagada"; withoutBlock: number };
  changes: { guides: number; rules: number };
};

export type MotorPipelineInput = {
  analysis: AnalysisDetailRecord;
  /** Course of each cited edition (origin side is what matters here). */
  editions: readonly { editionId: string; courseId: string }[];
  /** The student's chosen origin courses. */
  originCourseIds: readonly string[];
};

/** Null until there is an evaluated result to explain. */
export function motorPipeline(input: MotorPipelineInput): MotorPipeline | null {
  const a = input.analysis;
  if (a.status !== "completed" && a.status !== "needs_review") return null;

  const verdicts = [
    ...a.ruleVerdicts,
    ...a.blocks.flatMap((b) => b.ruleVerdicts),
  ];
  const guides = new Set(
    a.blocks.flatMap((b) => [
      ...b.originCourseEditionIds,
      ...b.destinationCourseEditionIds,
    ]),
  );
  const fragments = new Set(
    a.blocks.flatMap((b) => b.claims.map((c) => c.fragmentId)),
  );
  const rules = new Set(
    verdicts.map((v) => v.ruleId).filter((id): id is string => id !== null),
  );

  const courseOf = new Map(
    input.editions.map((e) => [e.editionId, e.courseId]),
  );
  const covered = new Set(
    a.blocks
      .flatMap((b) => b.originCourseEditionIds)
      .map((id) => courseOf.get(id))
      .filter((id): id is string => id !== undefined),
  );
  const withoutBlock =
    new Set(input.originCourseIds).size -
    [...new Set(input.originCourseIds)].filter((id) => covered.has(id)).length;

  const changes = a.changes ?? [];
  return {
    sources: {
      guides: guides.size,
      rules: rules.size,
      fragments: fragments.size,
    },
    rules: {
      checks: verdicts.length,
      warnings: verdicts.filter((v) => v.verdict !== "cumple").length,
    },
    reading: a.isPartial
      ? { kind: "apagada", withoutBlock }
      : {
          kind: "activa",
          citations: a.blocks.reduce((n, b) => n + b.claims.length, 0),
          withoutBlock,
        },
    changes: {
      guides: changes.filter((c) => c.kind === "course_edition_superseded")
        .length,
      rules: changes.filter((c) => c.kind === "rule_version_published").length,
    },
  };
}
