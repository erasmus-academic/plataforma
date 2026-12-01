import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "../../components/ui/button";

export default async function CatalogNotFound() {
  const t = await getTranslations("PublicCatalog");
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">{t("notFound")}</h1>
      <Link href="/catalogo" className={buttonVariants({ variant: "outline" })}>
        {t("backToCatalog")}
      </Link>
    </div>
  );
}
