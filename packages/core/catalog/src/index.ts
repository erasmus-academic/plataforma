export const moduleInfo = { name: "catalog", layer: "core" } as const;

export { listReviewCoverage } from "./coverage.ts";
export {
  type CreateCourseDraftInput,
  createCourseDraft,
  type PublishCourseEditionResult,
  publishCourseEdition,
} from "./editions.ts";
export {
  type EditionFilter,
  type EditionRecord,
  type EditionSnapshotRecord,
  listCurrentEditions,
  listEditionHistory,
  listEditionSnapshotsByIds,
  listPlanCourses,
  listPublicEditions,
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
