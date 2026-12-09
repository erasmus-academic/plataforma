import { listCurrentAnalysisEditions } from "@ea/catalog";
import { listDestinationAnalyses } from "@ea/engine";
import { listInstitutionsByIds } from "@ea/institutions";
import {
  getProposalDraft,
  getStudentContext,
  listProposalDrafts,
  listProposalVersions,
} from "@ea/mobility";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAccess } from "../../../../lib/access";
import { HomeNotice } from "../../_home/home-proposal";
import { latestByDestination } from "../../analisis/_motor/list";
import { proposalFrame } from "../_frame/frame";
import { ProposalFrameView } from "../_frame/proposal-frame";
import { ProposalDraftEditor } from "../proposal-draft-editor";
import { itemFromCurrentEdition } from "../proposal-seed";
import { ProposalVersionsTable } from "../proposal-versions-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("StudentProposals");
  return { title: t("editorMetaTitle") };
}

type DraftPageProps = {
  params: Promise<{ draftId: string }>;
};

export default async function StudentProposalDraftPage({
  params,
}: DraftPageProps) {
  const actor = await requireAccess(
    "student.area.enter",
    "/estudiante/propuestas",
  );
  const { draftId } = await params;

  // Unknown, foreign and malformed ids all answer 404: no existence leak.
  const result = await getProposalDraft(actor, draftId);
  if (!result.ok) {
    notFound();
  }
  const draft = result.draft;

  const [versionsResult, draftsResult, contextResult, analysesResult, t] =
    await Promise.all([
      listProposalVersions(actor),
      listProposalDrafts(actor),
      getStudentContext(actor),
      listDestinationAnalyses(actor),
      getTranslations("StudentProposals"),
    ]);
  // Blocks whose analysis changed since (needs review), and the Motor of
  // this destination to add blocks from it.
  const analyses = analysesResult.ok ? analysesResult.analyses : [];
  const blockAnalysisIds = new Set(
    draft.blocks.flatMap((b) => (b.analysisId ? [b.analysisId] : [])),
  );
  const reviewAnalysisIds = analyses
    .filter((a) => a.status === "needs_review" && blockAnalysisIds.has(a.id))
    .map((a) => a.id);
  const latest = latestByDestination(analyses).get(
    draft.destinationInstitutionId,
  );
  const motorHref = latest
    ? `/estudiante/analisis/${latest.id}`
    : "/estudiante/analisis";
  const drafts = draftsResult.ok ? draftsResult.drafts : [draft];
  const allVersions = versionsResult.ok ? versionsResult.versions : [];
  const institutions = await listInstitutionsByIds([
    draft.originInstitutionId,
    ...new Set(drafts.map((d) => d.destinationInstitutionId)),
  ]);

  const context = contextResult.ok ? contextResult.context : null;
  const originCourseIds =
    context &&
    context.institutionId === draft.originInstitutionId &&
    context.originCourseIds.length > 0
      ? context.originCourseIds
      : undefined;

  const [originEditions, destinationEditions] = await Promise.all([
    listCurrentAnalysisEditions({
      institutionId: draft.originInstitutionId,
      courseIds: originCourseIds,
    }),
    listCurrentAnalysisEditions({
      institutionId: draft.destinationInstitutionId,
    }),
  ]);

  const versions = allVersions.filter(
    (v) => v.destinationInstitutionId === draft.destinationInstitutionId,
  );
  const frame = proposalFrame({
    draft,
    drafts,
    versions: allVersions,
    institutions,
  });

  return (
    <div className="flex flex-col gap-7">
      <ProposalFrameView frame={frame} draftId={draft.id} />

      <ProposalDraftEditor
        key={draft.id}
        draft={{
          id: draft.id,
          title: draft.title,
          academicYear: draft.academicYear,
          period: draft.period,
          revision: draft.revision,
          blocks: draft.blocks,
          doubts: draft.doubts,
        }}
        originOptions={originEditions.map(itemFromCurrentEdition)}
        destinationOptions={destinationEditions.map(itemFromCurrentEdition)}
        reviewAnalysisIds={reviewAnalysisIds}
        motorHref={motorHref}
      />

      <ProposalVersionsTable
        versions={versions}
        headingId="draft-versions-heading"
        heading={t("versionsDestinationHeading")}
      />

      <HomeNotice />
    </div>
  );
}
