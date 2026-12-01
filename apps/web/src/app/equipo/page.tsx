import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SignOutButton } from "../../components/sign-out-button";
import { requireAccess } from "../../lib/access";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Team");
  return { title: t("metaTitle") };
}

export default async function EquipoPage() {
  await requireAccess("team.backoffice.enter", "/equipo");
  const t = await getTranslations();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold">{t("Team.title")}</h1>
      <p>{t("Team.body")}</p>
      <p>
        <Link href="/equipo/instituciones" className="underline">
          {t("InstitutionSections.institution")}
        </Link>
      </p>
      <p>
        <Link href="/equipo/normas" className="underline">
          {t("Rules.title")}
        </Link>
      </p>
      <p>
        <Link href="/cuenta/seguridad" className="underline">
          {t("Common.accountSecurityLink")}
        </Link>
      </p>
      <div>
        <SignOutButton />
      </div>
    </div>
  );
}
