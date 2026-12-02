export const moduleInfo = { name: "mobility", layer: "core" } as const;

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
  type ParsedStudentContextInput,
  type StudentContextInput,
  studentContextInput,
} from "./validation.ts";
