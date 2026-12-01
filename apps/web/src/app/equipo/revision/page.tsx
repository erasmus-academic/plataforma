import { authorize, GLOBAL_RESOURCE } from "@ea/identity";
import { listPublicInstitutions, listStudyPlanLabels } from "@ea/institutions";
import {
  getReviewDetail,
  getReviewOriginalStatus,
  listReviewQueue,
} from "@ea/sources";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { requireAccess } from "../../../lib/access";
import { publicSourceLink } from "../source-link";
import { isCaptureId } from "./capture-id";
import { ReviewExtraction } from "./extraction";
import { PublishReviewForm, ReviewNoteForm } from "./review-forms";

const path = "/equipo/revision";
type Detail = NonNullable<Awaited<ReturnType<typeof getReviewDetail>>>;
const outcomeMessages = {
  in_review: "noteSaved",
  rejected: "captureRejected",
  published: "editionPublished",
  unchanged: "editionUnchanged",
} as const;

export async function generateMetadata() {
  const t = await getTranslations("ReviewQueue");
  return { title: t("title") };
}

async function SelectedCapture({
  captureId,
  detail,
  canPublish,
  result,
  institution,
}: {
  captureId: string;
  detail: Detail;
  canPublish: boolean;
  result: unknown;
  institution: string;
}) {
  const decision = detail.reviews[0]?.decision ?? "pending";
  const reviewable = decision === "pending" || decision === "in_review";
  const [original, plans, t, common, format] = await Promise.all([
    getReviewOriginalStatus(captureId),
    canPublish && reviewable && detail.extraction
      ? listStudyPlanLabels(detail.institutionId)
      : [],
    getTranslations("ReviewQueue"),
    getTranslations("ReviewCommon"),
    getFormatter(),
  ]);
  const publicUrl = publicSourceLink(detail.url);
  const outcome = Object.entries(outcomeMessages).find(
    ([key]) => key === result,
  )?.[1];
  return (
    <section
      aria-labelledby="selected-capture"
      className="space-y-5 border-t pt-5"
    >
      <header className="space-y-1">
        <h2 id="selected-capture" className="break-words text-xl font-semibold">
          {detail.extraction?.extractedFields.title ?? t("captureDetail")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t("captureSummary", {
            institution,
            date: format.dateTime(detail.capturedAt, {
              dateStyle: "medium",
              timeStyle: "short",
            }),
            status: t("decision", { value: decision }),
          })}
        </p>
      </header>
      {outcome && (
        <p role="status" className="rounded-md border bg-muted p-3">
          {t(outcome)}
        </p>
      )}
      <div className="grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <ReviewExtraction
          extraction={detail.extraction}
          fragments={detail.fragments}
        />
        <section
          aria-labelledby="original-heading"
          className="self-start space-y-3 rounded-md border p-4 text-sm"
        >
          <h3 id="original-heading" className="text-lg font-semibold">
            {t("original")}
          </h3>
          {publicUrl ? (
            <p>
              <a
                href={publicUrl}
                className="underline"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("publicOriginal")}
              </a>
            </p>
          ) : (
            <p>{common("unknown")}</p>
          )}
          {original === "available" ? (
            <p>
              <a
                href={`/api/equipo/revision/${captureId}/original`}
                className="underline"
                download
              >
                {t("download")}
              </a>
            </p>
          ) : (
            <p>
              {t(
                original === "purged"
                  ? "originalPurged"
                  : "originalUnavailable",
              )}
            </p>
          )}
        </section>
      </div>
      {reviewable && (
        <div className="grid gap-5 border-y py-5">
          <ReviewNoteForm
            captureId={captureId}
            extractionId={detail.extraction?.id ?? null}
          />
          {canPublish &&
            (detail.extraction ? (
              <PublishReviewForm
                captureId={captureId}
                extractionId={detail.extraction.id}
                plans={plans.map(({ id, code, degreeName, validFrom }) => ({
                  id,
                  label: t("planOption", {
                    code,
                    degree: degreeName,
                    date: validFrom,
                  }),
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("publicationNeedsExtraction")}
              </p>
            ))}
        </div>
      )}
      <section aria-labelledby="history-heading" className="space-y-2">
        <h3 id="history-heading" className="text-lg font-semibold">
          {t("history")}
        </h3>
        {detail.reviews.length === 0 && <p>{t("noReviews")}</p>}
        <ol className="divide-y border-y text-sm">
          {detail.reviews.map(
            ({ id, decision, decidedAt, decidedBy, notes }) => (
              <li key={id} className="space-y-1 py-3">
                <p>
                  {t("historyEntry", {
                    status: t("decision", { value: decision }),
                    date: format.dateTime(decidedAt, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }),
                    author: t(decidedBy === null ? "automatic" : "team"),
                  })}
                </p>
                {notes && (
                  <p className="break-words whitespace-pre-wrap">
                    {decidedBy === null &&
                    notes.startsWith("extraction_quality:")
                      ? t("automaticNote")
                      : notes}
                  </p>
                )}
              </li>
            ),
          )}
        </ol>
      </section>
    </section>
  );
}

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireAccess("team.catalog.review", path);
  const { captura: captureId, resultado } = await searchParams;
  if (captureId !== undefined && !isCaptureId(captureId)) notFound();
  const [queue, detail, institutions, t, common, format] = await Promise.all([
    listReviewQueue(),
    captureId ? getReviewDetail(captureId) : null,
    listPublicInstitutions(),
    getTranslations("ReviewQueue"),
    getTranslations("ReviewCommon"),
    getFormatter(),
  ]);
  if (captureId && !detail) notFound();
  const names = new Map(institutions.map(({ id, name }) => [id, name]));
  const canPublish = authorize(
    actor,
    "team.catalog.publish",
    GLOBAL_RESOURCE,
  ).allowed;
  return (
    <div className="space-y-6">
      <Link href="/equipo" className="text-sm underline">
        {common("backToTeam")}
      </Link>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <section aria-labelledby="review-queue" className="space-y-2">
        <h2 id="review-queue" className="text-xl font-semibold">
          {t("queue")}
        </h2>
        {queue.length === 0 && <p>{t("empty")}</p>}
        <ul className="divide-y border-y text-sm">
          {queue.map(
            ({ id, title, url, capturedAt, decision, institutionId }) => (
              <li key={id} className="py-2">
                <Link
                  href={`${path}?captura=${id}#selected-capture`}
                  className="block rounded-sm p-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  aria-current={id === captureId ? "true" : undefined}
                  prefetch={false}
                >
                  <span className="block break-all font-medium underline">
                    {title ?? url}
                  </span>
                  <span className="text-muted-foreground">
                    {t("captureSummary", {
                      institution:
                        names.get(institutionId) ??
                        common("unknownInstitution"),
                      date: format.dateTime(capturedAt, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }),
                      status: t("decision", { value: decision ?? "pending" }),
                    })}
                  </span>
                </Link>
              </li>
            ),
          )}
        </ul>
      </section>
      {captureId && detail && (
        <SelectedCapture
          key={captureId}
          captureId={captureId}
          detail={detail}
          result={resultado}
          canPublish={canPublish}
          institution={
            names.get(detail.institutionId) ?? common("unknownInstitution")
          }
        />
      )}
    </div>
  );
}
