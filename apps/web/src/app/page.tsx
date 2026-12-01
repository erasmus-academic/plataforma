import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "../components/ui/button";

export default async function HomePage() {
  const t = await getTranslations();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-4xl font-bold">{t("Common.appName")}</h1>
      <p className="text-lg">{t("Home.intro")}</p>
      <p className="text-muted-foreground">{t("Home.underConstruction")}</p>
      <div className="flex flex-wrap gap-3">
        <Link href="/registro" className={buttonVariants()}>
          {t("Home.signUp")}
        </Link>
        <Link href="/entrar" className={buttonVariants({ variant: "outline" })}>
          {t("Home.signIn")}
        </Link>
        <Link
          href="/catalogo"
          className={buttonVariants({ variant: "outline" })}
        >
          {t("PublicCatalog.title")}
        </Link>
      </div>
    </div>
  );
}
