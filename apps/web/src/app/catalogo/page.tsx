import { listPublicInstitutions } from "@ea/institutions";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireAccess } from "../../lib/access";

export async function generateMetadata() {
  const t = await getTranslations("PublicCatalog");
  return { title: t("title") };
}

export default async function CatalogPage() {
  await requireAccess("catalog.public.read", "/catalogo");
  const [institutions, t] = await Promise.all([
    listPublicInstitutions(),
    getTranslations("PublicCatalog"),
  ]);
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <section aria-labelledby="institutions-title" className="space-y-3">
        <h2 id="institutions-title" className="text-xl font-semibold">
          {t("institutions")}
        </h2>
        {institutions.length ? (
          <ul className="divide-y rounded-md border">
            {institutions.map(({ id, name }) => (
              <li key={id}>
                <Link
                  href={`/catalogo/${id}`}
                  className="block rounded-sm px-4 py-3 font-medium underline underline-offset-4 hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("noInstitutions")}</p>
        )}
      </section>
    </div>
  );
}
