import {
  type DestinationOfferMetadata,
  type DestinationScreeningItem,
  screenDestinationsForStudent,
} from "@ea/engine";
import { listInstitutionsByIds } from "@ea/institutions";
import {
  type DestinationInterestRecord,
  getStudentContext,
  listDestinationInterests,
} from "@ea/mobility";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../../components/ui/alert";
import { requireAccess } from "../../../lib/access";
import { publicSourceLink } from "../../equipo/source-link";
import { DestinationInterestToggle } from "./destination-interest-toggle";
import {
  CompatibilityBadge,
  ScreeningStatusBadge,
} from "./screening-status-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("StudentComparison");
  return { title: t("metaTitle") };
}

type SourcedDeadlineView = {
  key: string;
  label: string;
  startsAt: string | null;
  endsAt: string | null;
  sourceUrl: string | null;
};

function collectSourcedDeadlines(
  offers: readonly DestinationOfferMetadata[],
  applicationWindowLabel: string,
): SourcedDeadlineView[] {
  const seen = new Set<string>();
  const items: SourcedDeadlineView[] = [];

  for (const offer of offers) {
    for (const deadline of offer.callDeadlines) {
      const dedupeKey = `${offer.callId}:${deadline.key}:${deadline.startsAt ?? ""}:${deadline.endsAt ?? ""}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      items.push({
        key: dedupeKey,
        label: deadline.label,
        startsAt: deadline.startsAt,
        endsAt: deadline.endsAt,
        sourceUrl: publicSourceLink(deadline.sourceUrl),
      });
    }

    if (
      offer.callDeadlines.length === 0 &&
      (offer.applicationOpensAt || offer.applicationClosesAt)
    ) {
      const dedupeKey = `${offer.callId}:window:${offer.applicationOpensAt ?? ""}:${offer.applicationClosesAt ?? ""}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        items.push({
          key: dedupeKey,
          label: `${applicationWindowLabel} (${offer.callTitle})`,
          startsAt: offer.applicationOpensAt,
          endsAt: offer.applicationClosesAt,
          sourceUrl: publicSourceLink(offer.callSourceUrl),
        });
      }
    }
  }

  return items;
}

export default async function StudentComparisonPage() {
  const actor = await requireAccess(
    "student.area.enter",
    "/estudiante/comparar",
  );

  const [contextResult, screeningResult, interestsResult, t] =
    await Promise.all([
      getStudentContext(actor),
      screenDestinationsForStudent(actor),
      listDestinationInterests(actor),
      getTranslations("StudentComparison"),
    ]);

  const context = contextResult.ok ? contextResult.context : null;
  const screening = screeningResult.ok ? screeningResult.screening : null;
  const interests: DestinationInterestRecord[] = interestsResult.ok
    ? interestsResult.interests
    : [];

  const screeningByDestId = new Map<string, DestinationScreeningItem>();
  for (const dest of screening?.destinations ?? []) {
    screeningByDestId.set(dest.destinationInstitutionId, dest);
  }

  const missingInstitutionIds = interests
    .map((item) => item.destinationInstitutionId)
    .filter((id) => !screeningByDestId.has(id));
  const extraInstitutions =
    missingInstitutionIds.length > 0
      ? await listInstitutionsByIds(missingInstitutionIds)
      : [];
  const extraInstitutionById = new Map(
    extraInstitutions.map((entry) => [entry.id, entry]),
  );

  const studiedDestIds = new Set(
    interests.map((item) => item.destinationInstitutionId),
  );
  const availableOtherDestinations = (screening?.destinations ?? []).filter(
    (dest) => !studiedDestIds.has(dest.destinationInstitutionId),
  );

  function formatDeadlineDates(start: string | null, end: string | null) {
    if (start && end) return t("deadlineRange", { start, end });
    if (start) return t("deadlineFrom", { start });
    if (end) return t("deadlineUntil", { end });
    return null;
  }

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
          <p className="font-medium">{t("disclaimer")}</p>
          <p className="text-xs text-muted-foreground">{t("screeningNote")}</p>
        </AlertDescription>
      </Alert>

      {!context ? (
        <Alert>
          <AlertTitle>{t("noContextTitle")}</AlertTitle>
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
          <section
            aria-labelledby="study-destinations-heading"
            className="space-y-3"
          >
            <h2
              id="study-destinations-heading"
              className="text-xl font-semibold"
            >
              {t("studyListHeading")}
            </h2>
            {interests.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("studyListEmpty")}
              </p>
            ) : (
              <div
                className="overflow-x-auto rounded-md border"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users can scroll wide comparison tables.
                tabIndex={0}
              >
                <table
                  className="w-full border-collapse text-sm"
                  aria-labelledby="study-destinations-heading"
                >
                  <thead className="border-b bg-muted">
                    <tr>
                      <th scope="col" className="p-3 text-start">
                        {t("colDestination")}
                      </th>
                      <th scope="col" className="p-3 text-start">
                        {t("colViability")}
                      </th>
                      <th scope="col" className="p-3 text-start">
                        {t("colCoverage")}
                      </th>
                      <th scope="col" className="p-3 text-start">
                        {t("colPeriodLanguage")}
                      </th>
                      <th scope="col" className="p-3 text-start">
                        {t("colDoubts")}
                      </th>
                      <th scope="col" className="p-3 text-start">
                        {t("colDeadlines")}
                      </th>
                      <th scope="col" className="p-3 text-end">
                        {t("colActions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {interests.map((interest) => {
                      const dest = screeningByDestId.get(
                        interest.destinationInstitutionId,
                      );
                      const fallbackInst = extraInstitutionById.get(
                        interest.destinationInstitutionId,
                      );
                      const institutionName =
                        dest?.destinationInstitutionName ??
                        fallbackInst?.name ??
                        t("unknownInstitution");
                      const country =
                        dest?.destinationInstitutionCountry ??
                        fallbackInst?.country ??
                        null;
                      const deadlines = dest
                        ? collectSourcedDeadlines(
                            dest.offers,
                            t("applicationWindowLabel"),
                          )
                        : [];

                      return (
                        <tr key={interest.id} className="align-top">
                          <th
                            scope="row"
                            className="p-3 text-start font-normal"
                          >
                            <div className="space-y-1">
                              <div className="font-semibold">
                                {institutionName}
                              </div>
                              {country ? (
                                <div className="text-xs text-muted-foreground">
                                  {country}
                                </div>
                              ) : null}
                              {interest.priority !== null ? (
                                <div className="text-xs text-muted-foreground">
                                  {t("priorityLabel", {
                                    priority: interest.priority,
                                  })}
                                </div>
                              ) : null}
                              {dest && dest.offers.length > 0 ? (
                                <ul className="space-y-1 pt-1">
                                  {dest.offers.map((offer) => {
                                    const offerHref = publicSourceLink(
                                      offer.sourceUrl,
                                    );
                                    return (
                                      <li
                                        key={offer.offerId}
                                        className="space-y-0.5 text-xs"
                                      >
                                        <span className="inline-block rounded border px-1.5 py-0.5 font-medium">
                                          {t("offerPublishedBadge")}
                                        </span>
                                        <div className="text-muted-foreground">
                                          {t("offerMeta", {
                                            programme: offer.programmeName,
                                            call: offer.callTitle,
                                            year: offer.academicYear,
                                            places: offer.places,
                                          })}
                                        </div>
                                        {offerHref ? (
                                          <a
                                            href={offerHref}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="underline"
                                          >
                                            {t("offerSourceLink")}
                                          </a>
                                        ) : null}
                                      </li>
                                    );
                                  })}
                                </ul>
                              ) : (
                                <p className="text-xs text-muted-foreground">
                                  {t("noOfferPublished")}
                                </p>
                              )}
                            </div>
                          </th>

                          <td className="p-3">
                            {dest ? (
                              <ScreeningStatusBadge
                                status={dest.screeningStatus}
                                label={t("screeningStatus", {
                                  value: dest.screeningStatus,
                                })}
                              />
                            ) : (
                              <ScreeningStatusBadge
                                status="sin_guias"
                                label={t("screeningStatus", {
                                  value: "sin_guias",
                                })}
                              />
                            )}
                          </td>

                          <td className="p-3">
                            {dest ? (
                              <div className="space-y-1 text-xs">
                                <p className="font-medium">
                                  {t("coverageSummary", {
                                    coverage: t("coverageStatus", {
                                      value: dest.coverage.status,
                                    }),
                                    editions:
                                      dest.coverage.totalCurrentEditions,
                                  })}
                                </p>
                                {dest.candidateCount > 0 ? (
                                  <p className="text-muted-foreground">
                                    {t("candidatesSummary", {
                                      total: dest.candidateCount,
                                      confirmed: dest.confirmedCandidateCount,
                                      unconfirmed: dest.unconfirmedCount,
                                    })}
                                  </p>
                                ) : (
                                  <p className="text-muted-foreground">
                                    {t("noCandidatesAvailable")}
                                  </p>
                                )}
                                {dest.excludedByRuleCount > 0 ? (
                                  <p className="text-muted-foreground">
                                    {t("excludedByRuleCount", {
                                      count: dest.excludedByRuleCount,
                                    })}
                                  </p>
                                ) : null}
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                {t("noCandidatesAvailable")}
                              </p>
                            )}
                          </td>

                          <td className="p-3">
                            {dest ? (
                              <div className="space-y-2 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium">
                                    {t("periodPrefix")}
                                  </span>
                                  <CompatibilityBadge
                                    status={dest.period.status}
                                    label={t("compatibilityStatus", {
                                      value: dest.period.status,
                                    })}
                                  />
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium">
                                    {t("languagePrefix")}
                                  </span>
                                  <CompatibilityBadge
                                    status={dest.language.status}
                                    label={t("compatibilityStatus", {
                                      value: dest.language.status,
                                    })}
                                  />
                                </div>
                              </div>
                            ) : (
                              <CompatibilityBadge
                                status="desconocido"
                                label={t("compatibilityStatus", {
                                  value: "desconocido",
                                })}
                              />
                            )}
                          </td>

                          <td className="p-3">
                            <div className="space-y-2 text-xs">
                              {dest ? <p>{dest.notice}</p> : null}
                              {dest?.period.citations.map((citation) => {
                                const href = publicSourceLink(
                                  citation.sourceUrl,
                                );
                                return href ? (
                                  <div key={`p:${citation.ruleId}`}>
                                    <a
                                      href={href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="underline"
                                    >
                                      {t("ruleCitationLink")}
                                    </a>
                                  </div>
                                ) : null;
                              })}
                              {interest.notes ? (
                                <p className="text-muted-foreground">
                                  {t("studentNoteLabel", {
                                    note: interest.notes,
                                  })}
                                </p>
                              ) : null}
                            </div>
                          </td>

                          <td className="p-3">
                            {deadlines.length === 0 ? (
                              <p className="text-xs text-muted-foreground">
                                {t("deadlinesEmpty")}
                              </p>
                            ) : (
                              <ul className="space-y-2 text-xs">
                                {deadlines.map((deadline) => {
                                  const dates = formatDeadlineDates(
                                    deadline.startsAt,
                                    deadline.endsAt,
                                  );
                                  return (
                                    <li
                                      key={deadline.key}
                                      className="space-y-0.5"
                                    >
                                      <div className="font-medium">
                                        {deadline.label}
                                      </div>
                                      {dates ? (
                                        <div className="text-muted-foreground">
                                          {dates}
                                        </div>
                                      ) : null}
                                      {deadline.sourceUrl ? (
                                        <a
                                          href={deadline.sourceUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="underline"
                                        >
                                          {t("deadlineSourceLink")}
                                        </a>
                                      ) : null}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </td>

                          <td className="p-3 text-end">
                            <DestinationInterestToggle
                              destinationInstitutionId={
                                interest.destinationInstitutionId
                              }
                              offerId={interest.offerId}
                              interestId={interest.id}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section
            aria-labelledby="available-offers-heading"
            className="space-y-3"
          >
            <h2 id="available-offers-heading" className="text-xl font-semibold">
              {t("availableOffersHeading")}
            </h2>
            {availableOtherDestinations.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("availableOffersEmpty")}
              </p>
            ) : (
              <div
                className="overflow-x-auto rounded-md border"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users can scroll wide tables.
                tabIndex={0}
              >
                <table
                  className="w-full border-collapse text-sm"
                  aria-labelledby="available-offers-heading"
                >
                  <thead className="border-b bg-muted">
                    <tr>
                      <th scope="col" className="p-3 text-start">
                        {t("colDestination")}
                      </th>
                      <th scope="col" className="p-3 text-start">
                        {t("colViability")}
                      </th>
                      <th scope="col" className="p-3 text-start">
                        {t("colCoverage")}
                      </th>
                      <th scope="col" className="p-3 text-end">
                        {t("colActions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {availableOtherDestinations.map((dest) => (
                      <tr
                        key={dest.destinationInstitutionId}
                        className="align-top"
                      >
                        <th scope="row" className="p-3 text-start font-normal">
                          <div className="font-semibold">
                            {dest.destinationInstitutionName}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {dest.destinationInstitutionCountry}
                          </div>
                        </th>
                        <td className="p-3">
                          <ScreeningStatusBadge
                            status={dest.screeningStatus}
                            label={t("screeningStatus", {
                              value: dest.screeningStatus,
                            })}
                          />
                        </td>
                        <td className="p-3 text-xs">
                          <p>
                            {t("coverageSummary", {
                              coverage: t("coverageStatus", {
                                value: dest.coverage.status,
                              }),
                              editions: dest.coverage.totalCurrentEditions,
                            })}
                          </p>
                          <p className="text-muted-foreground">
                            {dest.candidateCount > 0
                              ? t("candidatesSummary", {
                                  total: dest.candidateCount,
                                  confirmed: dest.confirmedCandidateCount,
                                  unconfirmed: dest.unconfirmedCount,
                                })
                              : t("noCandidatesAvailable")}
                          </p>
                        </td>
                        <td className="p-3 text-end">
                          <DestinationInterestToggle
                            destinationInstitutionId={
                              dest.destinationInstitutionId
                            }
                            offerId={dest.offers[0]?.offerId ?? null}
                            interestId={null}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
