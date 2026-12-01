import { listPublicEditions } from "@ea/catalog";
import { getPublicDegree } from "@ea/institutions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { buttonVariants } from "../../../../components/ui/button";
import { requireAccess } from "../../../../lib/access";

export async function generateMetadata() {
  const t = await getTranslations("PublicCatalog");
  return { title: t("courses") };
}

export default async function CatalogDegreePage({
  params,
}: {
  params: Promise<{ institutionId: string; degreeId: string }>;
}) {
  await requireAccess("catalog.public.read", "/catalogo");
  const { institutionId, degreeId } = await params;
  const [degree, t, format] = await Promise.all([
    getPublicDegree(institutionId, degreeId),
    getTranslations("PublicCatalog"),
    getFormatter(),
  ]);
  if (!degree) notFound();

  const plans = await Promise.all(
    degree.plans.map(async (plan) => ({
      ...plan,
      editions: await listPublicEditions({ studyPlanId: plan.id }),
    })),
  );
  return (
    <div className="space-y-6">
      <Link
        href={`/catalogo/${degree.institution.id}`}
        className={buttonVariants({ variant: "outline" })}
      >
        {t("backToInstitution")}
      </Link>
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">{degree.name}</h1>
        <p className="text-muted-foreground">{degree.institution.name}</p>
      </div>
      <section aria-labelledby="courses-title" className="space-y-5">
        <h2 id="courses-title" className="text-xl font-semibold">
          {t("courses")}
        </h2>
        {plans.length ? (
          plans.map((plan) => (
            <section
              key={plan.id}
              className="space-y-3"
              aria-labelledby={`plan-${plan.id}`}
            >
              <h3 id={`plan-${plan.id}`} className="font-semibold">
                {t("plan", { code: plan.code })}
              </h3>
              {plan.editions.length ? (
                <ul className="divide-y rounded-md border">
                  {plan.editions.map((edition, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: This server-rendered list has no item state and its public projection has no unique identifier.
                    <li key={index} className="space-y-3 p-4 wrap-break-word">
                      <h4 className="font-semibold">
                        {t("course", {
                          code: edition.code,
                          title: edition.title,
                        })}
                      </h4>
                      <dl className="grid gap-3 text-sm sm:grid-cols-2">
                        <div>
                          <dt className="text-muted-foreground">
                            {t("credits")}
                          </dt>
                          <dd className="tabular-nums">
                            {t("creditAmount", {
                              value: edition.creditsValue.replace(".", ","),
                              system: edition.creditsSystem,
                            })}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            {t("period")}
                          </dt>
                          <dd>
                            {edition.periodRaw ??
                              t("normalizedPeriod", {
                                value: edition.periodNormalized,
                              })}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            {t("languages")}
                          </dt>
                          <dd>
                            {edition.languages.length
                              ? format.list(edition.languages)
                              : t("notDeclared")}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            {t("capturedAt")}
                          </dt>
                          <dd>
                            <time dateTime={edition.capturedAt.toISOString()}>
                              {format.dateTime(edition.capturedAt, {
                                dateStyle: "long",
                                timeZone: "Europe/Madrid",
                              })}
                            </time>
                          </dd>
                        </div>
                      </dl>
                      <a
                        href={edition.sourceUrl}
                        rel="noopener noreferrer"
                        aria-label={t("originalFor", {
                          code: edition.code,
                          title: edition.title,
                        })}
                        className="inline-flex min-h-6 items-center rounded-sm text-sm font-medium underline underline-offset-4 hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {t("original")}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{t("noCourses")}</p>
              )}
            </section>
          ))
        ) : (
          <p className="text-muted-foreground">{t("noCourses")}</p>
        )}
      </section>
    </div>
  );
}
