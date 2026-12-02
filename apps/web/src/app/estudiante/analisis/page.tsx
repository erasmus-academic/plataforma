import { listDestinationAnalyses } from "@ea/engine";
import {
  listInstitutionsByIds,
  listPublicInstitutions,
} from "@ea/institutions";
import { getStudentContext } from "@ea/mobility";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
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
import { AnalysisRequestForm } from "./analysis-request-form";
import { RunStatusBadge } from "./status-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("StudentAnalysis");
  return { title: t("metaTitle") };
}

export default async function StudentAnalysisListPage() {
  const actor = await requireAccess(
    "student.area.enter",
    "/estudiante/analisis",
  );

  const [contextResult, analysesResult, publicInstitutions, t, format] =
    await Promise.all([
      getStudentContext(actor),
      listDestinationAnalyses(actor),
      listPublicInstitutions(),
      getTranslations("StudentAnalysis"),
      getFormatter(),
    ]);

  const context = contextResult.ok ? contextResult.context : null;
  const analyses = analysesResult.ok ? analysesResult.analyses : [];

  const institutionIds = new Set<string>();
  if (context) institutionIds.add(context.institutionId);
  for (const item of analyses) {
    institutionIds.add(item.originInstitutionId);
    institutionIds.add(item.destinationInstitutionId);
  }
  const institutions = await listInstitutionsByIds([...institutionIds]);
  const institutionNameById = new Map(
    institutions.map((entry) => [entry.id, entry.name]),
  );

  const destinationOptions = publicInstitutions.filter(
    (inst) => !context || inst.id !== context.institutionId,
  );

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
        <AlertTitle>{t("disclaimerTitle")}</AlertTitle>
        <AlertDescription>{t("disclaimer")}</AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>{t("requestHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!context ? (
            <Alert>
              <AlertTitle as="h3">{t("noContextTitle")}</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>{t("noContextBody")}</p>
                <Link
                  href="/estudiante/contexto"
                  className="inline-block underline"
                >
                  {t("configureContextLink")}
                </Link>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {t("contextSummary", {
                  institution:
                    institutionNameById.get(context.institutionId) ??
                    t("unknownInstitution"),
                  period: t("periodLabel", { value: context.period }),
                  count: context.originCourseIds.length,
                })}
              </p>
              {destinationOptions.length > 0 ? (
                <AnalysisRequestForm destinations={destinationOptions} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("noDestinations")}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="student-analyses-heading" className="space-y-3">
        <h2 id="student-analyses-heading" className="text-xl font-semibold">
          {t("listHeading")}
        </h2>
        {analyses.length > 0 ? (
          <div
            className="overflow-x-auto rounded-md border"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users can scroll wide tables.
            tabIndex={0}
          >
            <table
              className="w-full border-collapse text-sm"
              aria-labelledby="student-analyses-heading"
            >
              <thead className="border-b bg-muted">
                <tr>
                  <th scope="col" className="p-3 text-start">
                    {t("colDestination")}
                  </th>
                  <th scope="col" className="p-3 text-start">
                    {t("colStatus")}
                  </th>
                  <th scope="col" className="p-3 text-end">
                    {t("colBlocks")}
                  </th>
                  <th scope="col" className="p-3 text-start">
                    {t("colDate")}
                  </th>
                  <th scope="col" className="p-3 text-end">
                    {t("colAction")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {analyses.map((item) => {
                  const destinationName =
                    institutionNameById.get(item.destinationInstitutionId) ??
                    t("unknownInstitution");
                  return (
                    <tr key={item.id}>
                      <th scope="row" className="p-3 text-start font-medium">
                        {destinationName}
                      </th>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <RunStatusBadge
                            status={item.status}
                            label={t("runStatus", { value: item.status })}
                          />
                          {item.isPartial ? (
                            <span className="rounded border px-2 py-0.5 text-xs text-muted-foreground">
                              {t("partialBadge")}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="p-3 text-end tabular-nums">
                        {format.number(item.blocks.length)}
                      </td>
                      <td className="p-3">
                        <time dateTime={item.createdAt.toISOString()}>
                          {format.dateTime(item.createdAt, {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </time>
                      </td>
                      <td className="p-3 text-end">
                        <Link
                          href={`/estudiante/analisis/${item.id}`}
                          className="underline"
                        >
                          {t("openDetail")}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("listEmpty")}</p>
        )}
      </section>
    </div>
  );
}
