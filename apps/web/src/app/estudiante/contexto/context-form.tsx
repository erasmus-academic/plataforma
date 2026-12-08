"use client";

import type { MobilityPeriod } from "@ea/mobility";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useMemo, useState } from "react";
import {
  FormErrorSummary,
  type FormErrors,
} from "../../../components/form-error";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../../components/ui/alert";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";

export type ContextInstitutionOption = {
  id: string;
  name: string;
};

export type ContextDegreeOption = {
  id: string;
  institutionId: string;
  name: string;
};

export type ContextStudyPlanOption = {
  id: string;
  degreeId: string;
  code: string;
};

export type ContextPlanCohortOption = {
  id: string;
  degreeId: string;
  studyPlanId: string;
  academicYear: string;
};

export type ContextCourseOption = {
  courseId: string;
  institutionId: string;
  code: string;
  title: string;
  creditsValue: string;
  creditsSystem: string;
};

export type InitialStudentContext = {
  id: string;
  institutionId: string;
  degreeId: string;
  studyPlanId: string | null;
  planCohortId: string | null;
  academicYear: string | null;
  period: MobilityPeriod;
  languages: string[];
  originCourseIds: string[];
};

const SELECT_CLASS =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

const MOBILITY_PERIODS: readonly MobilityPeriod[] = ["S1", "S2", "anual"];

function parseLanguagesInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

export function StudentContextForm({
  initialContext,
  institutions,
  degrees,
  studyPlans,
  planCohorts,
  courses,
}: {
  initialContext: InitialStudentContext | null;
  institutions: readonly ContextInstitutionOption[];
  degrees: readonly ContextDegreeOption[];
  studyPlans: readonly ContextStudyPlanOption[];
  planCohorts: readonly ContextPlanCohortOption[];
  courses: readonly ContextCourseOption[];
}) {
  const router = useRouter();
  const t = useTranslations("StudentContext");

  const defaultInstitutionId =
    initialContext?.institutionId ?? institutions[0]?.id ?? "";
  const initialDegrees = degrees.filter(
    (entry) => entry.institutionId === defaultInstitutionId,
  );
  const defaultDegreeId =
    initialContext?.degreeId ?? initialDegrees[0]?.id ?? "";

  const [savedContextId, setSavedContextId] = useState<string | null>(
    initialContext?.id ?? null,
  );
  const [institutionId, setInstitutionId] = useState(defaultInstitutionId);
  const [degreeId, setDegreeId] = useState(defaultDegreeId);
  const [studyPlanId, setStudyPlanId] = useState(
    initialContext?.studyPlanId ?? "",
  );
  const [planCohortId, setPlanCohortId] = useState(
    initialContext?.planCohortId ?? "",
  );
  const [academicYear, setAcademicYear] = useState(
    initialContext?.academicYear ?? "",
  );
  const [period, setPeriod] = useState<MobilityPeriod>(
    initialContext?.period ?? "S1",
  );
  const [languagesInput, setLanguagesInput] = useState(
    (initialContext?.languages ?? []).join(", "),
  );
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>(
    initialContext?.originCourseIds ?? [],
  );
  const [courseFilter, setCourseFilter] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errors, setErrors] = useState<FormErrors | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const degreesForInstitution = useMemo(
    () => degrees.filter((entry) => entry.institutionId === institutionId),
    [degrees, institutionId],
  );
  const plansForDegree = useMemo(
    () => studyPlans.filter((entry) => entry.degreeId === degreeId),
    [studyPlans, degreeId],
  );
  const cohortsForSelection = useMemo(
    () =>
      planCohorts.filter(
        (entry) =>
          entry.degreeId === degreeId &&
          (!studyPlanId || entry.studyPlanId === studyPlanId),
      ),
    [planCohorts, degreeId, studyPlanId],
  );
  const coursesForInstitution = useMemo(
    () => courses.filter((entry) => entry.institutionId === institutionId),
    [courses, institutionId],
  );
  const filteredCourses = useMemo(() => {
    const query = courseFilter.trim().toLowerCase();
    if (!query) return coursesForInstitution;
    return coursesForInstitution.filter(
      (course) =>
        course.code.toLowerCase().includes(query) ||
        course.title.toLowerCase().includes(query),
    );
  }, [coursesForInstitution, courseFilter]);

  function handleInstitutionChange(nextInstitutionId: string) {
    setInstitutionId(nextInstitutionId);
    const nextDegrees = degrees.filter(
      (entry) => entry.institutionId === nextInstitutionId,
    );
    setDegreeId(nextDegrees[0]?.id ?? "");
    setStudyPlanId("");
    setPlanCohortId("");
    setSelectedCourseIds([]);
    setCourseFilter("");
    setStatusMessage(null);
  }

  function handleDegreeChange(nextDegreeId: string) {
    setDegreeId(nextDegreeId);
    setStudyPlanId("");
    setPlanCohortId("");
    setStatusMessage(null);
  }

  function handleStudyPlanChange(nextPlanId: string) {
    setStudyPlanId(nextPlanId);
    if (
      planCohortId &&
      !planCohorts.some(
        (entry) =>
          entry.id === planCohortId &&
          (!nextPlanId || entry.studyPlanId === nextPlanId),
      )
    ) {
      setPlanCohortId("");
    }
    setStatusMessage(null);
  }

  function toggleCourse(courseId: string) {
    setSelectedCourseIds((current) =>
      current.includes(courseId)
        ? current.filter((entry) => entry !== courseId)
        : [...current, courseId],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || deleting || !institutionId || !degreeId) return;
    setSubmitting(true);
    setErrors(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/estudiante/contexto", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          institutionId,
          degreeId,
          studyPlanId: studyPlanId || null,
          planCohortId: planCohortId || null,
          academicYear: academicYear.trim() || null,
          period,
          languages: parseLanguagesInput(languagesInput),
          originCourseIds: selectedCourseIds,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        context?: { id?: string };
        error?: string;
      } | null;

      if (!response.ok || !payload?.context?.id) {
        switch (payload?.error) {
          case "reference":
            setErrors({ summary: t("errorReference") });
            break;
          case "invalid":
            setErrors({ summary: t("errorInvalid") });
            break;
          default:
            setErrors({ summary: t("errorGeneric") });
            break;
        }
        setSubmitting(false);
        return;
      }

      setSavedContextId(payload.context.id);
      setConfirmDelete(false);
      setStatusMessage(t("saveSuccess"));
      setSubmitting(false);
      router.refresh();
    } catch {
      setErrors({ summary: t("errorGeneric") });
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (deleting || submitting) return;
    setDeleting(true);
    setErrors(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/estudiante/contexto", {
        method: "DELETE",
      });
      if (!response.ok) {
        setErrors({ summary: t("deleteError") });
        setDeleting(false);
        return;
      }

      setSavedContextId(null);
      setStudyPlanId("");
      setPlanCohortId("");
      setAcademicYear("");
      setPeriod("S1");
      setLanguagesInput("");
      setSelectedCourseIds([]);
      setConfirmDelete(false);
      setStatusMessage(t("deleteSuccess"));
      setDeleting(false);
      router.refresh();
    } catch {
      setErrors({ summary: t("deleteError") });
      setDeleting(false);
    }
  }

  const busy = submitting || deleting;

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-5">
        <FormErrorSummary id="student-context-errors" errors={errors} />

        {statusMessage ? (
          <Alert role="status">
            <AlertTitle>{t("statusHeading")}</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{statusMessage}</p>
              {savedContextId ? (
                <div className="flex flex-wrap gap-4 pt-1">
                  <Link href="/estudiante/comparar" className="underline">
                    {t("nextCompareLink")}
                  </Link>
                  <Link href="/estudiante/analisis" className="underline">
                    {t("nextAnalysisLink")}
                  </Link>
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="context-institution">{t("institutionLabel")}</Label>
            <select
              id="context-institution"
              name="institutionId"
              value={institutionId}
              onChange={(event) => handleInstitutionChange(event.target.value)}
              disabled={busy}
              required
              className={SELECT_CLASS}
            >
              <option value="" disabled>
                {t("institutionPlaceholder")}
              </option>
              {institutions.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="context-degree">{t("degreeLabel")}</Label>
            <select
              id="context-degree"
              name="degreeId"
              value={degreeId}
              onChange={(event) => handleDegreeChange(event.target.value)}
              disabled={busy || degreesForInstitution.length === 0}
              required
              className={SELECT_CLASS}
            >
              <option value="" disabled>
                {t("degreePlaceholder")}
              </option>
              {degreesForInstitution.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="context-study-plan">{t("studyPlanLabel")}</Label>
            <select
              id="context-study-plan"
              name="studyPlanId"
              value={studyPlanId}
              onChange={(event) => handleStudyPlanChange(event.target.value)}
              disabled={busy || plansForDegree.length === 0}
              className={SELECT_CLASS}
            >
              <option value="">{t("optionalUnselected")}</option>
              {plansForDegree.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.code}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="context-cohort">{t("cohortLabel")}</Label>
            <select
              id="context-cohort"
              name="planCohortId"
              value={planCohortId}
              onChange={(event) => setPlanCohortId(event.target.value)}
              disabled={busy || cohortsForSelection.length === 0}
              className={SELECT_CLASS}
            >
              <option value="">{t("optionalUnselected")}</option>
              {cohortsForSelection.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.academicYear}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="context-academic-year">
              {t("academicYearLabel")}
            </Label>
            <Input
              id="context-academic-year"
              name="academicYear"
              value={academicYear}
              onChange={(event) => setAcademicYear(event.target.value)}
              placeholder={t("academicYearPlaceholder")}
              disabled={busy}
            />
            <p className="text-xs text-muted-foreground">
              {t("academicYearHelp")}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="context-period">{t("periodLabel")}</Label>
            <select
              id="context-period"
              name="period"
              value={period}
              onChange={(event) =>
                setPeriod(event.target.value as MobilityPeriod)
              }
              disabled={busy}
              required
              className={SELECT_CLASS}
            >
              {MOBILITY_PERIODS.map((value) => (
                <option key={value} value={value}>
                  {t("periodOption", { value })}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="context-languages">{t("languagesLabel")}</Label>
          <Input
            id="context-languages"
            name="languages"
            value={languagesInput}
            onChange={(event) => setLanguagesInput(event.target.value)}
            placeholder={t("languagesPlaceholder")}
            disabled={busy}
          />
          <p className="text-xs text-muted-foreground">{t("languagesHelp")}</p>
        </div>

        <fieldset
          id="asignaturas"
          className="scroll-mt-6 space-y-3 rounded-md border p-4"
        >
          <legend className="px-1 text-sm font-semibold">
            {t("coursesHeading", { count: selectedCourseIds.length })}
          </legend>
          <p className="text-xs text-muted-foreground">{t("coursesHelp")}</p>

          {coursesForInstitution.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("coursesEmpty")}</p>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="context-course-filter">
                  {t("courseFilterLabel")}
                </Label>
                <Input
                  id="context-course-filter"
                  value={courseFilter}
                  onChange={(event) => setCourseFilter(event.target.value)}
                  placeholder={t("courseFilterPlaceholder")}
                  disabled={busy}
                />
              </div>

              {filteredCourses.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("courseFilterEmpty")}
                </p>
              ) : (
                <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {filteredCourses.map((course) => {
                    const checked = selectedCourseIds.includes(course.courseId);
                    const inputId = `origin-course-${course.courseId}`;
                    return (
                      <li key={course.courseId}>
                        <label
                          htmlFor={inputId}
                          className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm hover:bg-muted/50"
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCourse(course.courseId)}
                            disabled={busy}
                            className="mt-1 h-4 w-4"
                          />
                          <span>
                            {t("courseItemLabel", {
                              code: course.code,
                              title: course.title,
                              credits: course.creditsValue,
                              system: course.creditsSystem,
                            })}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || !institutionId || !degreeId}>
            {submitting ? t("savingButton") : t("saveButton")}
          </Button>
          {savedContextId ? (
            <Link
              href="/estudiante/comparar"
              className="text-sm font-medium underline"
            >
              {t("nextCompareLink")}
            </Link>
          ) : null}
        </div>
      </form>

      {savedContextId ? (
        <section
          aria-labelledby="delete-context-heading"
          className="space-y-3 rounded-md border border-destructive/30 p-4"
        >
          <h2 id="delete-context-heading" className="text-base font-semibold">
            {t("deleteHeading")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("deleteBody")}</p>
          {!confirmDelete ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
            >
              {t("deleteButton")}
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="destructive"
                onClick={handleDelete}
                disabled={busy}
              >
                {deleting ? t("deletingButton") : t("deleteConfirmButton")}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmDelete(false)}
                disabled={busy}
              >
                {t("deleteCancelButton")}
              </Button>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
