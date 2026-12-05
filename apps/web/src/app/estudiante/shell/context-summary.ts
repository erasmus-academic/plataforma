import type { MobilityPeriod } from "@ea/mobility";

/** What the sidebar shows about the student's academic context. */
export type StudentContextSummary = {
  institution: string;
  degree: string | null;
  academicYear: string | null;
  period: MobilityPeriod;
  languages: string[];
};

type ContextInput = {
  institutionId: string;
  degreeId: string;
  academicYear: string | null;
  period: MobilityPeriod;
  languages: readonly string[];
};

type InstitutionInput = { id: string; code: string; name: string };
type DegreeInput = { id: string; name?: unknown };

/**
 * Builds the summary from records already authorised and read by the caller.
 * Uses the institution code (short) when there is one; never invents names.
 */
export function summarizeStudentContext(
  context: ContextInput,
  institution: InstitutionInput | undefined,
  degree: DegreeInput | undefined,
): StudentContextSummary | null {
  if (!institution) return null;
  const degreeName =
    degree && typeof degree.name === "string" && degree.name.length > 0
      ? degree.name
      : null;
  return {
    institution: institution.code || institution.name,
    degree: degreeName,
    academicYear: context.academicYear
      ? context.academicYear.replace("-", "/")
      : null,
    period: context.period,
    languages: [...context.languages],
  };
}
