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

/** Block editions identify covered courses. Only an unchanged context also identifies the uncovered ones. */
export function verifiedOriginCoverage({
  analysis,
  originContext,
  editions,
}: OriginCoverageInput) {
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
  const blockEditions: BlockEdition[] = [];
  for (const id of originIds) {
    const edition = snapshots.get(id);
    if (
      !edition ||
      edition.institutionId !== analysis.originInstitutionId ||
      edition.status !== "published" ||
      !edition.publishedAt ||
      edition.publishedAt > analysis.createdAt ||
      !remaining.delete(edition.courseId)
    )
      return null;
    blockEditions.push(edition);
  }
  return { blockEditions, withoutBlock: remaining.size };
}
