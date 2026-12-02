import { listEditionSnapshotsByIds } from "@ea/catalog";
import { getDestinationAnalysis } from "@ea/engine";
import type { Actor } from "@ea/identity";
import {
  listInstitutionsByIds,
  listPublicInstitutions,
} from "@ea/institutions";
import {
  getStudentContext,
  listProposalDrafts,
  listProposalVersions,
} from "@ea/mobility";
import { listFragmentsByIds } from "@ea/sources";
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
import {
  ProposalCreateForm,
  type ProposalCreateSeed,
} from "./proposal-create-form";
import { buildProposalSeed } from "./proposal-seed";
import { ProposalVersionsTable } from "./proposal-versions-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("StudentProposals");
  return { title: t("metaTitle") };
}

type ProposalsPageProps = {
  searchParams: Promise<{ analysisId?: string | string[] }>;
};

/**
 * Loads a completed analysis of the signed-in student and maps it to the
 * blocks and doubts of a new draft. Any failure means "no seed".
 */
async function loadSeed(
  actor: Actor,
  analysisId: string,
  originInstitutionId: string,
) {
  const result = await getDestinationAnalysis(actor, analysisId);
  if (!result.ok) return null;
  const analysis = result.analysis;
  if (
    analysis.status !== "completed" ||
    analysis.originInstitutionId !== originInstitutionId
  ) {
    return null;
  }
  const editionIds = new Set<string>();
  const fragmentIds = new Set<string>();
  for (const block of analysis.blocks) {
    for (const id of block.originCourseEditionIds) editionIds.add(id);
    for (const id of block.destinationCourseEditionIds) editionIds.add(id);
    for (const claim of block.claims) fragmentIds.add(claim.fragmentId);
  }
  const [editions, fragments] = await Promise.all([
    listEditionSnapshotsByIds([...editionIds]),
    listFragmentsByIds([...fragmentIds]),
  ]);
  return buildProposalSeed(analysis, editions, fragments);
}

export default async function StudentProposalsPage({
  searchParams,
}: ProposalsPageProps) {
  const actor = await requireAccess(
    "student.area.enter",
    "/estudiante/propuestas",
  );
  const { analysisId: rawAnalysisId } = await searchParams;
  const analysisId =
    typeof rawAnalysisId === "string" && rawAnalysisId ? rawAnalysisId : null;

  const [
    contextResult,
    draftsResult,
    versionsResult,
    publicInstitutions,
    t,
    format,
  ] = await Promise.all([
    getStudentContext(actor),
    listProposalDrafts(actor),
    listProposalVersions(actor),
    listPublicInstitutions(),
    getTranslations("StudentProposals"),
    getFormatter(),
  ]);

  const context = contextResult.ok ? contextResult.context : null;
  const drafts = draftsResult.ok ? draftsResult.drafts : [];
  const versions = versionsResult.ok ? versionsResult.versions : [];

  const institutionIds = new Set<string>();
  if (context) institutionIds.add(context.institutionId);
  for (const draft of drafts) {
    institutionIds.add(draft.destinationInstitutionId);
  }
  const institutions = await listInstitutionsByIds([...institutionIds]);
  const institutionNameById = new Map(
    institutions.map((entry) => [entry.id, entry.name]),
  );

  const destinationOptions = publicInstitutions
    .filter((inst) => !context || inst.id !== context.institutionId)
    .map((inst) => ({ id: inst.id, name: inst.name }));

  const existingDraftIdByDestination: Record<string, string> = {};
  for (const draft of drafts) {
    existingDraftIdByDestination[draft.destinationInstitutionId] = draft.id;
  }

  const seedRecord =
    analysisId && context
      ? await loadSeed(actor, analysisId, context.institutionId)
      : null;
  const seedDestinationName = seedRecord
    ? destinationOptions.find(
        (option) => option.id === seedRecord.destinationInstitutionId,
      )?.name
    : undefined;
  const seed: ProposalCreateSeed | null =
    seedRecord && seedDestinationName
      ? { ...seedRecord, destinationName: seedDestinationName }
      : null;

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
        <AlertDescription className="space-y-1">
          <p>{t("disclaimer")}</p>
          <p>
            <strong>{t("unofficialMark")}</strong> · {t("unofficialNote")}
          </p>
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>{t("createHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!context ? (
            <Alert>
              <AlertTitle as="h3">{t("noContextTitle")}</AlertTitle>
              <AlertDescription>{t("noContextBody")}</AlertDescription>
            </Alert>
          ) : (
            <>
              {analysisId && !seed ? (
                <Alert role="status">
                  <AlertTitle as="h3">{t("seedUnavailableTitle")}</AlertTitle>
                  <AlertDescription>
                    {t("seedUnavailableBody")}
                  </AlertDescription>
                </Alert>
              ) : null}
              {destinationOptions.length > 0 ? (
                <ProposalCreateForm
                  destinations={destinationOptions}
                  existingDraftIdByDestination={existingDraftIdByDestination}
                  defaultAcademicYear={context.academicYear}
                  defaultPeriod={context.period}
                  seed={seed}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("noDestinations")}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="student-drafts-heading" className="space-y-3">
        <h2 id="student-drafts-heading" className="text-xl font-semibold">
          {t("draftsHeading")}
        </h2>
        {drafts.length > 0 ? (
          <div
            className="overflow-x-auto rounded-md border"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users can scroll wide tables.
            tabIndex={0}
          >
            <table
              className="w-full border-collapse text-sm"
              aria-labelledby="student-drafts-heading"
            >
              <thead className="border-b bg-muted">
                <tr>
                  <th scope="col" className="p-3 text-start">
                    {t("colTitle")}
                  </th>
                  <th scope="col" className="p-3 text-start">
                    {t("colDestination")}
                  </th>
                  <th scope="col" className="p-3 text-start">
                    {t("colPeriod")}
                  </th>
                  <th scope="col" className="p-3 text-end">
                    {t("colRevision")}
                  </th>
                  <th scope="col" className="p-3 text-end">
                    {t("colBlocks")}
                  </th>
                  <th scope="col" className="p-3 text-end">
                    {t("colOpenDoubts")}
                  </th>
                  <th scope="col" className="p-3 text-start">
                    {t("colUpdated")}
                  </th>
                  <th scope="col" className="p-3 text-end">
                    {t("colAction")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {drafts.map((draft) => (
                  <tr key={draft.id}>
                    <th scope="row" className="p-3 text-start font-medium">
                      {draft.title}
                    </th>
                    <td className="p-3">
                      {institutionNameById.get(
                        draft.destinationInstitutionId,
                      ) ?? t("unknownInstitution")}
                    </td>
                    <td className="p-3">
                      {t("periodOption", { value: draft.period })}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {format.number(draft.revision)}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {format.number(draft.blocks.length)}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {format.number(
                        draft.doubts.filter((doubt) => !doubt.resolved).length,
                      )}
                    </td>
                    <td className="p-3">
                      <time dateTime={draft.updatedAt.toISOString()}>
                        {format.dateTime(draft.updatedAt, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </time>
                    </td>
                    <td className="p-3 text-end">
                      <Link
                        href={`/estudiante/propuestas/${draft.id}`}
                        className="underline"
                        aria-label={t("openDraftNamed", { title: draft.title })}
                      >
                        {t("openDraft")}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("draftsEmpty")}</p>
        )}
      </section>

      <ProposalVersionsTable
        versions={versions}
        headingId="student-versions-heading"
        heading={t("versionsHeading")}
      />
    </div>
  );
}
