/** Candidate courses, evidence-based comparison, applicable rules, N:M blocks without double-counting credits, statuses (recommended, conditional, not assessed) and abstention. */
export const moduleInfo = { name: "engine", layer: "core" } as const;

export {
  aggregateDimensionCompatibility,
  type EvaluateLanguageInput,
  type EvaluatePeriodInput,
  evaluateLanguageCompatibility,
  evaluatePeriodCompatibility,
} from "./compatibility.ts";
export {
  computeGuideCoverage,
  selectCurrentEditionsPerCourse,
} from "./coverage.ts";
export {
  classifyScreenedCourse,
  screenDestinations,
} from "./screening.ts";
export { screenDestinationsForStudent } from "./service.ts";
export {
  type CompatibilityStatus,
  type CourseScreeningStatus,
  type DestinationOfferMetadata,
  type DestinationScreeningItem,
  type DestinationScreeningReport,
  type DestinationScreeningStatus,
  type DimensionCompatibility,
  type GuideCoverage,
  type GuideCoverageStatus,
  type RuleCitation,
  SCREENING_DISCLAIMER,
  SCREENING_VERSION,
  type ScreenDestinationsInput,
  type ScreenDestinationsResult,
  type ScreenedCourse,
  type ScreeningError,
  type ScreeningQueryOptions,
  type ScreeningRuleScope,
  type ScreeningStudentInput,
} from "./types.ts";
export {
  type ParsedScreeningQuery,
  screeningQuerySchema,
} from "./validation.ts";
