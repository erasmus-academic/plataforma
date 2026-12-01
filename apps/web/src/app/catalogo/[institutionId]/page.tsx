import { getPublicInstitution } from "@ea/institutions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "../../../components/ui/button";
import { requireAccess } from "../../../lib/access";

export async function generateMetadata() {
  const t = await getTranslations("PublicCatalog");
  return { title: t("degrees") };
}

export default async function CatalogInstitutionPage({
  params,
}: {
  params: Promise<{ institutionId: string }>;
}) {
  await requireAccess("catalog.public.read", "/catalogo");
  const { institutionId } = await params;
  const [institution, t] = await Promise.all([
    getPublicInstitution(institutionId),
    getTranslations("PublicCatalog"),
  ]);
  if (!institution) notFound();

  return (
    <div className="space-y-6">
      <Link href="/catalogo" className={buttonVariants({ variant: "outline" })}>
        {t("backToCatalog")}
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight">
        {institution.name}
      </h1>
      <section aria-labelledby="degrees-title" className="space-y-3">
        <h2 id="degrees-title" className="text-xl font-semibold">
          {t("degrees")}
        </h2>
        {institution.degrees.length ? (
          <ul className="divide-y rounded-md border">
            {institution.degrees.map(({ id, name }) => (
              <li key={id}>
                <Link
                  href={`/catalogo/${institution.id}/${id}`}
                  className="block rounded-sm px-4 py-3 font-medium underline underline-offset-4 hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("noDegrees")}</p>
        )}
      </section>
    </div>
  );
}
