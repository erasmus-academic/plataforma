import {
  listCurrentAnalysisEditions,
  listEditionSnapshotsByIds,
} from "@ea/catalog";
import {
  getDestinationAnalysis,
  selectOneCurrentEditionPerCourse,
} from "@ea/engine";
import { listInstitutionsByIds } from "@ea/institutions";
import { getStudentContext, listProposalDrafts } from "@ea/mobility";
import { listFragmentsByIds } from "@ea/sources";
import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../../../components/ui/alert";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { requireAccess } from "../../../../lib/access";
import { publicSourceLink } from "../../../equipo/source-link";
import { HomeNotice } from "../../_home/home-proposal";
import {
  canVerifyOriginContext,
  motorHeader,
  originEditionsFromSnapshots,
} from "../_motor/header";
import { MotorHeaderView } from "../_motor/motor-header";
import { AnalysisProgressWatcher } from "../analysis-progress-watcher";
import { BlockStatusBadge } from "../status-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("StudentAnalysis");
  return { title: t("detailMetaTitle") };
}

type DetailPageProps = {
  params: Promise<{ analysisId: string }>;
};

export default async function StudentAnalysisDetailPage({
  params,
}: DetailPageProps) {
  const actor = await requireAccess(
    "student.area.enter",
    "/estudiante/analisis",
  );
  const { analysisId } = await params;

  const result = await getDestinationAnalysis(actor, analysisId);
  if (!result.ok) {
    if (result.error === "invalid") {
      notFound();
    }
    forbidden();
  }

  const analysis = result.analysis;
  const editionIds = new Set<string>();
  const fragmentIds = new Set<string>();
  for (const block of analysis.blocks) {
    for (const id of block.originCourseEditionIds) editionIds.add(id);
    for (const id of block.destinationCourseEditionIds) editionIds.add(id);
    for (const claim of block.claims) fragmentIds.add(claim.fragmentId);
  }

  const [institutions, editions, fragments, contextResult, draftsResult, t] =
    await Promise.all([
      listInstitutionsByIds([
        analysis.originInstitutionId,
        analysis.destinationInstitutionId,
      ]),
      listEditionSnapshotsByIds([...editionIds]),
      listFragmentsByIds([...fragmentIds]),
      getStudentContext(actor),
      listProposalDrafts(actor),
      getTranslations("StudentAnalysis"),
    ]);
  const context = contextResult.ok ? contextResult.context : null;
  const originContext = context
    ? {
        id: context.id,
        institutionId: context.institutionId,
        originCourseIds: context.originCourseIds,
        updatedAt: context.updatedAt,
      }
    : null;
  const editionById = new Map(
    editions.map((entry) => [entry.editionId, entry]),
  );
  const selectedOriginEditions =
    context && canVerifyOriginContext(analysis, originContext)
      ? selectOneCurrentEditionPerCourse(
          await listCurrentAnalysisEditions({
            institutionId: context.institutionId,
            courseIds: context.originCourseIds,
          }),
          context.academicYear,
        )
      : [];
  const missingOriginEditionIds = selectedOriginEditions
    .map((entry) => entry.editionId)
    .filter((id) => !editionById.has(id));
  const extraOriginSnapshots =
    missingOriginEditionIds.length > 0
      ? await listEditionSnapshotsByIds(missingOriginEditionIds)
      : [];
  const originEditions = originEditionsFromSnapshots(
    selectedOriginEditions.map((entry) => entry.editionId),
    [...editions, ...extraOriginSnapshots],
  );
  const destinationRecord = institutions.find(
    (entry) => entry.id === analysis.destinationInstitutionId,
  );
  const header = motorHeader({
    analysis,
    destination: destinationRecord
      ? {
          id: destinationRecord.id,
          name: destinationRecord.name,
          code: destinationRecord.code || null,
        }
      : null,
    editions,
    originContext,
    originEditions,
    draftId:
      (draftsResult.ok
        ? draftsResult.drafts.find(
            (d) =>
              d.destinationInstitutionId === analysis.destinationInstitutionId,
          )?.id
        : null) ?? null,
  });

  const fragmentSourceById = new Map(
    fragments.map((entry) => [entry.id, entry.sourceUrl]),
  );

  return (
    <div className="flex flex-col gap-7">
      <MotorHeaderView
        header={header}
        analysisId={analysis.id}
        now={new Date()}
      />

      <AnalysisProgressWatcher
        analysisId={analysis.id}
        initialStatus={analysis.status}
      />

      {analysis.isPartial ? (
        <Alert role="status">
          <AlertTitle>{t("partialTitle")}</AlertTitle>
          <AlertDescription>{t("partialBody")}</AlertDescription>
        </Alert>
      ) : null}

      {analysis.status === "needs_review" ? (
        <Alert role="status">
          <AlertTitle>{t("needsReviewTitle")}</AlertTitle>
          <AlertDescription>{t("needsReviewBody")}</AlertDescription>
        </Alert>
      ) : null}

      {analysis.status === "failed" ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>{t("failedTitle")}</AlertTitle>
          <AlertDescription>{t("failedBody")}</AlertDescription>
        </Alert>
      ) : null}

      {analysis.ruleVerdicts.length > 0 ? (
        <section aria-labelledby="proposal-rules-heading" className="space-y-3">
          <h2 id="proposal-rules-heading" className="text-xl font-semibold">
            {t("proposalRulesHeading")}
          </h2>
          <ul className="space-y-2">
            {analysis.ruleVerdicts.map((verdict) => {
              const sourceHref = publicSourceLink(verdict.sourceUrl);
              return (
                <li
                  key={`${verdict.ruleId ?? "none"}:${verdict.type}:${verdict.verdict}:${verdict.sourceUrl ?? ""}`}
                  className="rounded-md border p-3 text-sm space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {t("ruleType", { value: verdict.type })}
                    </span>
                    <span className="rounded border px-2 py-0.5 text-xs font-medium">
                      {t("ruleVerdict", { value: verdict.verdict })}
                    </span>
                  </div>
                  {verdict.sourceQuote ? (
                    <blockquote className="border-l-2 pl-3 text-xs text-muted-foreground">
                      {verdict.sourceQuote}
                    </blockquote>
                  ) : null}
                  {sourceHref ? (
                    <a
                      href={sourceHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-xs underline"
                    >
                      {t("ruleSourceLink")}
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {analysis.doubts.length > 0 ? (
        <section aria-labelledby="general-doubts-heading" className="space-y-3">
          <h2 id="general-doubts-heading" className="text-xl font-semibold">
            {t("generalDoubtsHeading")}
          </h2>
          <ul className="space-y-2">
            {analysis.doubts.map((doubt) => {
              const sourceHref = publicSourceLink(doubt.sourceUrl);
              return (
                <li
                  key={doubt.id}
                  className="rounded-md border p-3 text-sm space-y-1"
                >
                  <p>{doubt.message}</p>
                  {sourceHref ? (
                    <a
                      href={sourceHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-xs underline"
                    >
                      {t("doubtSourceLink")}
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="analysis-blocks-heading" className="space-y-4">
        <h2 id="analysis-blocks-heading" className="text-xl font-semibold">
          {t("blocksHeading")}
        </h2>
        {analysis.blocks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("blocksEmpty")}</p>
        ) : (
          <div className="space-y-4">
            {analysis.blocks.map((block) => (
              <Card key={block.id}>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                  <CardTitle as="h3" className="text-lg">
                    {t("blockTitle", { number: block.blockIndex + 1 })}
                  </CardTitle>
                  <BlockStatusBadge
                    status={block.status}
                    label={t("blockStatus", { value: block.status })}
                  />
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2 rounded-md border p-3">
                      <h4 className="text-sm font-semibold">
                        {t("originCoursesHeading")}
                      </h4>
                      <ul className="space-y-2 text-sm">
                        {block.originCourseEditionIds.map((editionId) => {
                          const edition = editionById.get(editionId);
                          const sourceHref = edition
                            ? publicSourceLink(edition.sourceUrl)
                            : null;
                          return (
                            <li key={editionId} className="space-y-0.5">
                              <div className="font-medium">
                                {edition
                                  ? `${edition.code} · ${edition.title}`
                                  : t("unknownCourse", {
                                      id: editionId.slice(0, 8),
                                    })}
                              </div>
                              {edition ? (
                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                  <span>
                                    {t("courseCredits", {
                                      amount: edition.creditsValue,
                                      system: edition.creditsSystem,
                                    })}
                                  </span>
                                  {sourceHref ? (
                                    <a
                                      href={sourceHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="underline"
                                    >
                                      {t("originalGuideLink")}
                                    </a>
                                  ) : null}
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                      <p className="border-t pt-2 text-xs font-medium text-muted-foreground">
                        {t("creditsTotal", {
                          amount: block.originCreditsTotal,
                          system: block.creditsSystem,
                        })}
                      </p>
                    </div>

                    <div className="space-y-2 rounded-md border p-3">
                      <h4 className="text-sm font-semibold">
                        {t("destinationCoursesHeading")}
                      </h4>
                      <ul className="space-y-2 text-sm">
                        {block.destinationCourseEditionIds.map((editionId) => {
                          const edition = editionById.get(editionId);
                          const sourceHref = edition
                            ? publicSourceLink(edition.sourceUrl)
                            : null;
                          return (
                            <li key={editionId} className="space-y-0.5">
                              <div className="font-medium">
                                {edition
                                  ? `${edition.code} · ${edition.title}`
                                  : t("unknownCourse", {
                                      id: editionId.slice(0, 8),
                                    })}
                              </div>
                              {edition ? (
                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                  <span>
                                    {t("courseCredits", {
                                      amount: edition.creditsValue,
                                      system: edition.creditsSystem,
                                    })}
                                  </span>
                                  {sourceHref ? (
                                    <a
                                      href={sourceHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="underline"
                                    >
                                      {t("originalGuideLink")}
                                    </a>
                                  ) : null}
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                      <p className="border-t pt-2 text-xs font-medium text-muted-foreground">
                        {t("creditsTotal", {
                          amount: block.destinationCreditsTotal,
                          system: block.creditsSystem,
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold">
                      {t("evidencesHeading")}
                    </h4>
                    {block.claims.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {t("evidencesEmpty")}
                      </p>
                    ) : (
                      <ul className="space-y-3">
                        {block.claims.map((claim) => {
                          const sourceHref = publicSourceLink(
                            fragmentSourceById.get(claim.fragmentId) ?? null,
                          );
                          return (
                            <li
                              key={claim.id}
                              className="rounded-md border p-3 text-sm space-y-2"
                            >
                              <p>{claim.rationale}</p>
                              <blockquote className="border-l-2 pl-3 text-xs text-muted-foreground">
                                {claim.quotedText}
                              </blockquote>
                              {sourceHref ? (
                                <a
                                  href={sourceHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-block text-xs underline"
                                >
                                  {t("citationSourceLink")}
                                </a>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {block.ruleVerdicts.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="text-sm font-semibold">
                        {t("blockRulesHeading")}
                      </h4>
                      <ul className="space-y-2">
                        {block.ruleVerdicts.map((verdict) => {
                          const sourceHref = publicSourceLink(
                            verdict.sourceUrl,
                          );
                          return (
                            <li
                              key={`${verdict.ruleId ?? "none"}:${verdict.type}:${verdict.verdict}:${verdict.sourceUrl ?? ""}`}
                              className="rounded-md border p-3 text-sm space-y-1"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium">
                                  {t("ruleType", { value: verdict.type })}
                                </span>
                                <span className="rounded border px-2 py-0.5 text-xs font-medium">
                                  {t("ruleVerdict", { value: verdict.verdict })}
                                </span>
                              </div>
                              {verdict.sourceQuote ? (
                                <blockquote className="border-l-2 pl-3 text-xs text-muted-foreground">
                                  {verdict.sourceQuote}
                                </blockquote>
                              ) : null}
                              {sourceHref ? (
                                <a
                                  href={sourceHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-block text-xs underline"
                                >
                                  {t("ruleSourceLink")}
                                </a>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  {block.doubts.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="text-sm font-semibold">
                        {t("blockDoubtsHeading")}
                      </h4>
                      <ul className="space-y-2">
                        {block.doubts.map((doubt) => {
                          const sourceHref = publicSourceLink(doubt.sourceUrl);
                          return (
                            <li
                              key={doubt.id}
                              className="rounded-md border p-3 text-sm space-y-1"
                            >
                              <p>{doubt.message}</p>
                              {sourceHref ? (
                                <a
                                  href={sourceHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-block text-xs underline"
                                >
                                  {t("doubtSourceLink")}
                                </a>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <HomeNotice />
    </div>
  );
}
