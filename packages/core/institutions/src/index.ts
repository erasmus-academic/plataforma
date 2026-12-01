export const moduleInfo = { name: "institutions", layer: "core" } as const;

export {
  evaluateRules,
  type RuleEvaluationInput,
  type RuleVerdict,
} from "./evaluate-rules.ts";
export {
  type AgreementRecord,
  type CallDeadline,
  type CallRecord,
  type ListAgreementsFilter,
  type ListCallsFilter,
  type ListOffersFilter,
  listAgreements,
  listCalls,
  listOffers,
  listProgrammes,
  type OfferDetail,
  type OfferRecord,
  type ProgrammeRecord,
  saveAgreement,
  saveCall,
  saveOffer,
  saveProgramme,
} from "./offers.ts";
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
