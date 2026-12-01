export const moduleInfo = { name: "institutions", layer: "core" } as const;

export {
  evaluateRules,
  type RuleEvaluationInput,
  type RuleVerdict,
} from "./evaluate-rules.ts";
export {
  getPublicDegree,
  getPublicInstitution,
  listPublicInstitutions,
  listStudyPlanLabels,
} from "./public-catalog.ts";
export {
  type EntryKind,
  type EntryRecord,
  getStudyPlanInstitutionId,
  institutionExists,
  listEntries,
  type SaveResult,
  saveEntry,
} from "./registry.ts";
export { type RuleType, ruleTypes } from "./rule-parameters.ts";
export { listRules, type RuleRecord, saveRule } from "./rules.ts";
