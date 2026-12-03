import { listCurrentAnalysisEditions } from "@ea/catalog";
import { listInstitutionsByIds } from "@ea/institutions";
import {
  getProposalDraft,
  getStudentContext,
  listProposalVersions,
} from "@ea/mobility";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../../../components/ui/alert";
import { requireAccess } from "../../../../lib/access";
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

  const [versionsResult, institutions, contextResult, t] = await Promise.all([
    listProposalVersions(actor, {
      destinationInstitutionId: draft.destinationInstitutionId,
    }),
    listInstitutionsByIds([
      draft.originInstitutionId,
      draft.destinationInstitutionId,
    ]),
    getStudentContext(actor),
    getTranslations("StudentProposals"),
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

  const versions = versionsResult.ok ? versionsResult.versions : [];
  const institutionNameById = new Map(
    institutions.map((entry) => [entry.id, entry.name]),
  );
  const originName =
    institutionNameById.get(draft.originInstitutionId) ??
    t("unknownInstitution");
  const destinationName =
    institutionNameById.get(draft.destinationInstitutionId) ??
    t("unknownInstitution");

  return (
    <div className="space-y-6">
      <Link href="/estudiante/propuestas" className="text-sm underline">
        {t("backToList")}
      </Link>

      <div className="space-y-2">
        <h1 className="text-3xl font-bold">
          {t("editorHeading", { title: draft.title })}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("editorSubtitle", {
            destination: destinationName,
            origin: originName,
          })}
        </p>
      </div>

      <Alert role="note">
        <AlertTitle>{t("disclaimerTitle")}</AlertTitle>
        <AlertDescription className="space-y-1">
          <p>{t("disclaimer")}</p>
          <p>
            <strong>{t("unofficialMark")}</strong> · {t("unofficialNote")}
          </p>
        </AlertDescription>
      </Alert>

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
      />

      <ProposalVersionsTable
        versions={versions}
        headingId="draft-versions-heading"
        heading={t("versionsDestinationHeading")}
      />
    </div>
  );
}
