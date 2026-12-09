import type { EditionSnapshotRecord } from "@ea/catalog";
import type { AnalysisDetailRecord } from "@ea/engine";
import type { StudentContextRecord } from "@ea/mobility";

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

export type OriginCoverageInput = {
  analysis: AnalysisDetailRecord;
  editions: readonly BlockEdition[];
  originContext: Pick<
    StudentContextRecord,
    "id" | "institutionId" | "originCourseIds" | "updatedAt"
  > | null;
};

/** An origin edition the analysis really read, published before it ran. */
function provenOrigin<E extends BlockEdition>(
  edition: E | undefined,
  analysis: AnalysisDetailRecord,
): edition is E {
  return (
    edition !== undefined &&
    edition.institutionId === analysis.originInstitutionId &&
    edition.status === "published" &&
    edition.publishedAt !== null &&
    edition.publishedAt <= analysis.createdAt
  );
}

/**
 * Block editions identify covered courses. Only an unchanged context also
 * identifies the uncovered ones; the input editions the analysis recorded
 * (`inputEditionIds`) prove which edition of each uncovered course it read.
 */
export function verifiedOriginCoverage<E extends BlockEdition>({
  analysis,
  originContext,
  editions,
}: Omit<OriginCoverageInput, "editions"> & { editions: readonly E[] }) {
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
  const blockEditions: E[] = [];
  for (const id of originIds) {
    const edition = snapshots.get(id);
    if (!provenOrigin(edition, analysis) || !remaining.delete(edition.courseId))
      return null;
    blockEditions.push(edition);
  }

  /** The chosen courses with no block, in the student's order. */
  const uncoveredCourseIds = originContext.originCourseIds.filter(
    (id, i, all) => remaining.has(id) && all.indexOf(id) === i,
  );
  const inputByCourse = new Map<string, E>();
  const ambiguous = new Set<string>();
  for (const id of new Set(analysis.inputEditionIds ?? [])) {
    const edition = snapshots.get(id);
    if (!provenOrigin(edition, analysis) || !remaining.has(edition.courseId))
      continue;
    // Two input editions for one course would be ambiguous: prove neither.
    if (inputByCourse.has(edition.courseId)) ambiguous.add(edition.courseId);
    inputByCourse.set(edition.courseId, edition);
  }
  const uncoveredEditions = uncoveredCourseIds
    .filter((id) => !ambiguous.has(id))
    .map((id) => inputByCourse.get(id))
    .filter((e): e is E => e !== undefined);

  return {
    blockEditions,
    withoutBlock: remaining.size,
    uncoveredCourseIds,
    /** The edition the analysis read for each uncovered course, when proven. */
    uncoveredEditions,
    /** Every chosen course has a proven edition (block or input). */
    complete: uncoveredEditions.length === uncoveredCourseIds.length,
  };
}
