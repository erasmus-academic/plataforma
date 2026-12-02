export const moduleInfo = { name: "catalog", layer: "core" } as const;

export { listReviewCoverage } from "./coverage.ts";
export {
  type CreateCourseDraftInput,
  createCourseDraft,
  type PublishCourseEditionHooks,
  type PublishCourseEditionResult,
  publishCourseEdition,
} from "./editions.ts";
export {
  buildEditionEmbeddingText,
  type CourseEditionEmbeddingRecord,
  type CourseEditionEmbeddingSource,
  computeEditionEmbeddingContentHash,
  getPublishedEditionForEmbedding,
  listCourseEditionEmbeddings,
  normalizeEmbeddingVector,
  type StoreCourseEditionEmbeddingInput,
  type StoreCourseEditionEmbeddingResult,
  storeCourseEditionEmbedding,
} from "./embeddings.ts";
export {
  type AnalysisCourseEdition,
  type EditionFilter,
  type EditionRecord,
  type EditionSnapshotRecord,
  listCurrentAnalysisEditions,
  listCurrentEditions,
  listCurrentEditionsForInstitutions,
  listEditionHistory,
  listEditionSnapshotsByIds,
  listPlanCourses,
  listPublicEditions,
  type ScreeningCourseEdition,
  verifyCoursesBelongToInstitution,
} from "./queries.ts";
export {
  type AssociatePlanCourseInput,
  associatePlanCourse,
  type CourseRecord,
  type PlanCourseRecord,
  type ResolveCourseInput,
  resolveCourse,
} from "./registry.ts";
export { publishReviewedCapture } from "./review-publication.ts";
export {
  CatalogError,
  type FieldFragmentRefs,
  type Period,
} from "./validation.ts";
