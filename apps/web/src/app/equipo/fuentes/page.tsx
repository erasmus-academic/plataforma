import { listPublicInstitutions } from "@ea/institutions";
import { listSourceSummaries } from "@ea/sources";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { requireAccess } from "../../../lib/access";
import { publicSourceLink } from "../source-link";

export async function generateMetadata() {
  const t = await getTranslations("ReviewSources");
  return { title: t("title") };
}

export default async function SourcesPage() {
  await requireAccess("team.sources.read", "/equipo/fuentes");
  const [rows, institutions, t, common, format] = await Promise.all([
    listSourceSummaries(),
    listPublicInstitutions(),
    getTranslations("ReviewSources"),
    getTranslations("ReviewCommon"),
    getFormatter(),
  ]);
  const names = new Map(institutions.map(({ id, name }) => [id, name]));

  return (
    <div className="space-y-6">
      <Link href="/equipo" className="text-sm underline">
        {common("backToTeam")}
      </Link>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      {rows.length === 0 && <p>{t("empty")}</p>}
      <ul className="divide-y border-y">
        {rows.map(({ source, lastAttempt, captureCount }) => {
          const url = publicSourceLink(source.url);
          const legal = publicSourceLink(source.legalNoticeUrl);
          return (
            <li key={source.id} className="space-y-3 py-4">
              <h2 className="font-semibold">
                {names.get(source.institutionId) ??
                  common("unknownInstitution")}
              </h2>
              {url ? (
                <a
                  href={url}
                  className="block break-all text-sm underline"
                  rel="noreferrer"
                >
                  {url}
                </a>
              ) : (
                <p>{common("unknown")}</p>
              )}
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-medium">{common("status")}</dt>
                  <dd>{t("sourceStatus", { value: source.status })}</dd>
                </div>
                <div>
                  <dt className="font-medium">{t("captureCount")}</dt>
                  <dd>{format.number(captureCount)}</dd>
                </div>
                <div>
                  <dt className="font-medium">{t("robots")}</dt>
                  <dd>{t("robotsStatus", { value: source.robotsStatus })}</dd>
                  {source.robotsCheckedAt && (
                    <dd>
                      <time dateTime={source.robotsCheckedAt.toISOString()}>
                        {format.dateTime(source.robotsCheckedAt, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </time>
                    </dd>
                  )}
                </div>
                <div>
                  <dt className="font-medium">{t("tdm")}</dt>
                  <dd>
                    {t("tdmReservation", { value: source.tdmReservation })}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium">{t("legalNotice")}</dt>
                  <dd className="break-words">
                    {source.legalNoticeSummary ?? common("unknown")}
                  </dd>
                  {legal && (
                    <dd>
                      <a href={legal} className="underline" rel="noreferrer">
                        {t("openLegal")}
                      </a>
                    </dd>
                  )}
                </div>
                <div>
                  <dt className="font-medium">{t("lastAttempt")}</dt>
                  {lastAttempt ? (
                    <>
                      <dd>{t("outcome", { value: lastAttempt.outcome })}</dd>
                      <dd>
                        <time dateTime={lastAttempt.attemptedAt.toISOString()}>
                          {format.dateTime(lastAttempt.attemptedAt, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </time>
                      </dd>
                    </>
                  ) : (
                    <dd>{t("noAttempt")}</dd>
                  )}
                </div>
              </dl>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
