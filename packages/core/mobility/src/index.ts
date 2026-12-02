export const moduleInfo = { name: "mobility", layer: "core" } as const;

export {
  type AddDestinationInterestResult,
  addDestinationInterest,
  type ClearDestinationInterestsResult,
  clearDestinationInterests,
  type DestinationInterestAuthError,
  type DestinationInterestRecord,
  type DestinationInterestTarget,
  type GetDestinationInterestResult,
  getDestinationInterest,
  type ListDestinationInterestsResult,
  listDestinationInterests,
  type RemoveDestinationInterestResult,
  removeDestinationInterest,
  type UpdateDestinationInterestResult,
  updateDestinationInterest,
} from "./destination-interest.ts";
export {
  type ContextAuthError,
  type DeleteStudentContextResult,
  deleteStudentContext,
  type GetStudentContextResult,
  getStudentContext,
  getStudentContextForAction,
  type MobilityPeriod,
  type SaveStudentContextResult,
  type StudentContextReadAction,
  type StudentContextRecord,
  type StudentContextTarget,
  saveStudentContext,
} from "./student-context.ts";
export {
  type DestinationInterestAddInput,
  type DestinationInterestUpdateInput,
  destinationInterestAddInput,
  destinationInterestUpdateInput,
  type ParsedDestinationInterestAddInput,
  type ParsedDestinationInterestUpdateInput,
  type ParsedStudentContextInput,
  type StudentContextInput,
  studentContextInput,
} from "./validation.ts";
