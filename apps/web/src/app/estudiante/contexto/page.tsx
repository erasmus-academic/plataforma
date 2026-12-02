import { listCurrentEditionsForInstitutions } from "@ea/catalog";
import { listEntries } from "@ea/institutions";
import { getStudentContext } from "@ea/mobility";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../../components/ui/alert";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../components/ui/card";
import { requireAccess } from "../../../lib/access";
import {
  type ContextCourseOption,
  type ContextDegreeOption,
  type ContextInstitutionOption,
  type ContextPlanCohortOption,
  type ContextStudyPlanOption,
  StudentContextForm,
} from "./context-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("StudentContext");
  return { title: t("metaTitle") };
}

export default async function StudentContextPage() {
  const actor = await requireAccess(
    "student.area.enter",
    "/estudiante/contexto",
  );

  const [
    contextResult,
    institutionRows,
    degreeRows,
    studyPlanRows,
    planCohortRows,
    t,
  ] = await Promise.all([
    getStudentContext(actor),
    listEntries("institution"),
    listEntries("degree"),
    listEntries("studyPlan"),
    listEntries("planCohort"),
    getTranslations("StudentContext"),
  ]);

  const institutions: ContextInstitutionOption[] = institutionRows
    .map((row) => ({
      id: row.id,
      name: String(row.name ?? ""),
    }))
    .filter((row) => row.name.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name, "es"));

  const degrees: ContextDegreeOption[] = degreeRows
    .map((row) => ({
      id: row.id,
      institutionId: String(row.institutionId ?? ""),
      name: String(row.name ?? ""),
    }))
    .filter((row) => row.institutionId.length > 0 && row.name.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name, "es"));

  const studyPlans: ContextStudyPlanOption[] = studyPlanRows
    .map((row) => ({
      id: row.id,
      degreeId: String(row.degreeId ?? ""),
      code: String(row.code ?? ""),
    }))
    .filter((row) => row.degreeId.length > 0 && row.code.length > 0)
    .sort((left, right) => left.code.localeCompare(right.code, "es"));

  const planCohorts: ContextPlanCohortOption[] = planCohortRows
    .map((row) => ({
      id: row.id,
      degreeId: String(row.degreeId ?? ""),
      studyPlanId: String(row.studyPlanId ?? ""),
      academicYear: String(row.academicYear ?? ""),
    }))
    .filter(
      (row) =>
        row.degreeId.length > 0 &&
        row.studyPlanId.length > 0 &&
        row.academicYear.length > 0,
    )
    .sort((left, right) =>
      right.academicYear.localeCompare(left.academicYear, "es"),
    );

  const editions = await listCurrentEditionsForInstitutions(
    institutions.map((entry) => entry.id),
  );
  const seenCourseIds = new Set<string>();
  const courses: ContextCourseOption[] = [];
  for (const edition of editions) {
    if (seenCourseIds.has(edition.courseId)) continue;
    seenCourseIds.add(edition.courseId);
    courses.push({
      courseId: edition.courseId,
      institutionId: edition.institutionId,
      code: edition.code,
      title: edition.title,
      creditsValue: edition.creditsValue,
      creditsSystem: edition.creditsSystem,
    });
  }

  const existing = contextResult.ok ? contextResult.context : null;

  return (
    <div className="space-y-6">
      <Link href="/estudiante" className="text-sm underline">
        {t("backToStudent")}
      </Link>

      <div className="space-y-2">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      <Alert role="note">
        <AlertTitle>{t("privacyTitle")}</AlertTitle>
        <AlertDescription>{t("privacyBody")}</AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>{t("formHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          {institutions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("noInstitutions")}
            </p>
          ) : (
            <StudentContextForm
              initialContext={
                existing
                  ? {
                      id: existing.id,
                      institutionId: existing.institutionId,
                      degreeId: existing.degreeId,
                      studyPlanId: existing.studyPlanId,
                      planCohortId: existing.planCohortId,
                      academicYear: existing.academicYear,
                      period: existing.period,
                      languages: existing.languages,
                      originCourseIds: existing.originCourseIds,
                    }
                  : null
              }
              institutions={institutions}
              degrees={degrees}
              studyPlans={studyPlans}
              planCohorts={planCohorts}
              courses={courses}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
