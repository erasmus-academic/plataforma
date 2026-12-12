import { listEditionSnapshotsByIds } from "@ea/catalog";
import {
  getDestinationAnalysis,
  listOriginAnalysisEditions,
  selectOneCurrentEditionPerCourse,
} from "@ea/engine";
import { listInstitutionsByIds } from "@ea/institutions";
import { getStudentContext, listProposalDrafts } from "@ea/mobility";
import { listFragmentsByIds } from "@ea/sources";
import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAccess } from "../../../../lib/access";
import { HomeNotice } from "../../_home/home-proposal";
import { motorBlocks, proposalChecks } from "../_motor/blocks";
import { motorReview } from "../_motor/changes";
import { motorHeader } from "../_motor/header";
import { MotorBlocksView } from "../_motor/motor-blocks";
import { MotorCommands } from "../_motor/motor-commands";
import { MotorHeaderView } from "../_motor/motor-header";
import { MotorPipelineView } from "../_motor/motor-pipeline";
import { MotorReviewBand } from "../_motor/motor-review";
import {
  MotorFailed,
  MotorProposalChecks,
  MotorSkeleton,
} from "../_motor/motor-states";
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
  // Guides a change replaced, to name them in the «A revisar» band.
  for (const change of analysis.changes ?? [])
    if (change.kind === "course_edition_superseded")
      editionIds.add(change.previousVersionId);

  const [institutions, blockEditions, fragments, contextResult, draftsResult] =
    await Promise.all([
      listInstitutionsByIds([
        analysis.originInstitutionId,
        analysis.destinationInstitutionId,
      ]),
      listEditionSnapshotsByIds([...editionIds]),
      listFragmentsByIds([...fragmentIds]),
      getStudentContext(actor),
      listProposalDrafts(actor),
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
          (
            await listOriginAnalysisEditions({
              ...context,
              originCourseIds: missing,
            })
          ).editions,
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

  const review = motorReview({ analysis, editions });
  const checks = proposalChecks(analysis);
  const running = analysis.status === "queued" || analysis.status === "running";

  return (
    <div className="flex flex-col gap-7">
      <MotorHeaderView
        header={header}
        analysisId={analysis.id}
        now={new Date()}
      />

      {review && review.length > 0 ? (
        <MotorReviewBand
          items={review}
          origin={originRecord?.name ?? ""}
          destination={destinationRecord?.name ?? ""}
        />
      ) : null}

      <AnalysisProgressWatcher
        analysisId={analysis.id}
        initialStatus={analysis.status}
      />
      {running ? <MotorSkeleton /> : null}
      {analysis.status === "failed" ? <MotorFailed /> : null}

      {pipeline ? <MotorPipelineView pipeline={pipeline} /> : null}

      {blocks ? (
        <MotorBlocksView
          view={blocks}
          destination={destinationRecord?.name ?? ""}
        />
      ) : null}

      {blocks ? (
        <MotorCommands
          view={blocks}
          destination={destinationRecord?.name ?? ""}
          proposalHref={
            header.proposal?.kind === "abrir" ? header.proposal.href : null
          }
        />
      ) : null}

      <MotorProposalChecks rules={checks.rules} doubts={checks.doubts} />

      <HomeNotice />
    </div>
  );
}
