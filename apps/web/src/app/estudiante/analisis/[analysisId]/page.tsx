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
import { requireAccess } from "../../../../lib/access";
import { publicSourceLink } from "../../../equipo/source-link";
import { HomeNotice } from "../../_home/home-proposal";
import { motorBlocks } from "../_motor/blocks";
import { motorHeader } from "../_motor/header";
import { MotorBlocksView } from "../_motor/motor-blocks";
import { MotorHeaderView } from "../_motor/motor-header";
import { MotorPipelineView } from "../_motor/motor-pipeline";
import { verifiedOriginCoverage } from "../_motor/origin-coverage";
import { motorPipeline } from "../_motor/pipeline";
import { AnalysisProgressWatcher } from "../analysis-progress-watcher";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("StudentAnalysis");
  return { title: t("detailMetaTitle") };
}

type DetailPageProps = {
  params: Promise<{ analysisId: string }>;
  searchParams: Promise<{ bloque?: string | string[] }>;
};

export default async function StudentAnalysisDetailPage({
  params,
  searchParams,
}: DetailPageProps) {
  const actor = await requireAccess(
    "student.area.enter",
    "/estudiante/analisis",
  );
  const { analysisId } = await params;
  const { bloque } = await searchParams;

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

  const [
    institutions,
    blockEditions,
    fragments,
    contextResult,
    draftsResult,
    t,
  ] = await Promise.all([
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
  // A chosen course without a block is proven by the edition the analysis
  // recorded as input; those snapshots are read only when there is one.
  const firstCoverage = verifiedOriginCoverage({
    analysis,
    editions: blockEditions,
    originContext: context,
  });
  const editions =
    firstCoverage && firstCoverage.uncoveredCourseIds.length > 0
      ? [
          ...blockEditions,
          ...(await listEditionSnapshotsByIds(
            (analysis.inputEditionIds ?? []).filter(
              (id) => !editionIds.has(id),
            ),
          )),
        ]
      : blockEditions;
  const coverage = verifiedOriginCoverage({
    analysis,
    editions,
    originContext: context,
  });
  const drafts = draftsResult.ok ? draftsResult.drafts : [];
  const draft =
    drafts
      .filter(
        (d) => d.destinationInstitutionId === analysis.destinationInstitutionId,
      )
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0] ?? null;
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
    originContext: context,
    draftId: draft?.id ?? null,
  });

  const pipeline = motorPipeline({
    analysis,
    editions,
    originContext: context,
  });
  // Chosen courses without a block, only when the context is unchanged: the
  // edition the analysis read, or the current one when it read none.
  const uncoveredIds = coverage?.uncoveredCourseIds ?? [];
  const proven = new Map(
    (coverage?.uncoveredEditions ?? []).map((e) => [e.courseId, e]),
  );
  const missing = uncoveredIds.filter((id) => !proven.has(id));
  const current =
    context && missing.length > 0
      ? selectOneCurrentEditionPerCourse(
          await listCurrentAnalysisEditions({
            institutionId: context.institutionId,
            courseIds: missing,
          }),
          context.academicYear,
        )
      : [];
  const uncovered = uncoveredIds
    .map((id) => proven.get(id) ?? current.find((e) => e.courseId === id))
    .filter((e) => e !== undefined)
    .map((e) => ({
      courseId: e.courseId,
      title: e.title,
      creditsValue: e.creditsValue,
      creditsSystem: e.creditsSystem,
    }));
  const originRecord = institutions.find(
    (entry) => entry.id === analysis.originInstitutionId,
  );
  const blocks = motorBlocks({
    analysis,
    destination: {
      name: destinationRecord?.name ?? "",
      code: destinationRecord?.code || null,
    },
    origin: {
      name: originRecord?.name ?? "",
      code: originRecord?.code || null,
    },
    editions,
    fragments,
    uncovered,
    originTotal:
      header.headline.kind === "resultado" ? header.headline.total : null,
    drafts,
    selected: typeof bloque === "string" ? bloque : null,
  });

  return (
    <div className="flex flex-col gap-7">
      <MotorHeaderView
        header={header}
        analysisId={analysis.id}
        now={new Date()}
      />

      {pipeline ? <MotorPipelineView pipeline={pipeline} /> : null}

      {blocks ? (
        <MotorBlocksView
          view={blocks}
          destination={destinationRecord?.name ?? ""}
        />
      ) : null}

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

      <HomeNotice />
    </div>
  );
}
