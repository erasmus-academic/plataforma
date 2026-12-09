import {
  listCurrentAnalysisEditions,
  listEditionSnapshotsByIds,
  listPlanCourses,
} from "@ea/catalog";
import {
  listDestinationAnalyses,
  selectOneCurrentEditionPerCourse,
} from "@ea/engine";
import {
  getDegreeCentreId,
  listInstitutionsByIds,
  listPublishedRulesForInstitution,
} from "@ea/institutions";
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
import { madridDate } from "../../_home/build-home";
import { HomeNotice } from "../../_home/home-proposal";
import { latestByDestination } from "../../analisis/_motor/list";
import { draftChecks } from "../_frame/checks";
import { proposalFrame } from "../_frame/frame";
import { ProposalChecks } from "../_frame/proposal-checks";
import { ProposalCommands } from "../_frame/proposal-commands";
import { ProposalFrameView } from "../_frame/proposal-frame";
import { ProposalVersions } from "../_frame/proposal-versions";
import { versionChanges, versionList } from "../_frame/versions";
import { ProposalDraftEditor } from "../proposal-draft-editor";
import { itemFromCurrentEdition } from "../proposal-seed";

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

  const [versionsResult, draftsResult, contextResult, analysesResult] =
    await Promise.all([
      listProposalVersions(actor),
      listProposalDrafts(actor),
      getStudentContext(actor),
      listDestinationAnalyses(actor),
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

  // «Comprobaciones» (block 3): the centre's rules in force evaluated on the
  // saved draft, against today's selection and declared languages.
  const sameOrigin =
    context !== null && context.institutionId === draft.originInstitutionId;
  const selected = sameOrigin
    ? selectOneCurrentEditionPerCourse(originEditions, context.academicYear)
    : [];
  const withEdition = new Set(selected.map((e) => e.courseId));
  const [rules, centreId, destinationSnapshots, planCourses] =
    await Promise.all([
      listPublishedRulesForInstitution(draft.originInstitutionId),
      sameOrigin
        ? getDegreeCentreId(draft.originInstitutionId, context.degreeId)
        : Promise.resolve(null),
      listEditionSnapshotsByIds(
        draft.blocks.flatMap((b) =>
          b.destinationItems.flatMap((i) => (i.editionId ? [i.editionId] : [])),
        ),
      ),
      sameOrigin &&
      context.studyPlanId &&
      context.originCourseIds.some((id) => !withEdition.has(id))
        ? listPlanCourses(context.studyPlanId)
        : Promise.resolve([]),
    ]);
  const planTitle = new Map(
    planCourses.map((r) => [r.course.id, r.course.title]),
  );
  const checks = draftChecks({
    blocks: draft.blocks,
    doubts: draft.doubts,
    period: draft.period,
    rules,
    scope: {
      institutionId: draft.originInstitutionId,
      centreId,
      degreeId: sameOrigin ? context.degreeId : null,
      studyPlanId: sameOrigin ? context.studyPlanId : null,
    },
    asOf: madridDate(new Date()),
    declaredLanguages: sameOrigin ? context.languages : [],
    editionLanguages: new Map(
      destinationSnapshots.map((e) => [e.editionId, e.languages]),
    ),
    selection: sameOrigin
      ? context.originCourseIds.map((courseId) => {
          const e = selected.find((x) => x.courseId === courseId);
          return {
            courseId,
            editionId: e?.editionId ?? null,
            title: e?.title ?? planTitle.get(courseId) ?? "",
            credits: e?.creditsValue ?? null,
            system: e?.creditsSystem ?? null,
          };
        })
      : [],
  });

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

      <div className="flex flex-wrap items-start gap-7">
        <div className="min-w-0 flex-[999_1_560px]">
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
        </div>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 lg:sticky lg:top-6">
          <ProposalChecks checks={checks} />
          <ProposalVersions
            versions={versionList(versions)}
            changes={versionChanges(draft.blocks, versions)}
          />
        </aside>
      </div>

      <ProposalCommands
        frame={frame}
        draftId={draft.id}
        blocks={draft.blocks}
      />

      <HomeNotice />
    </div>
  );
}
