import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SignOutButton } from "../../components/sign-out-button";
import { requireAccess } from "../../lib/access";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Student");
  return { title: t("metaTitle") };
}

export default async function EstudiantePage() {
  await requireAccess("student.area.enter", "/estudiante");
  const t = await getTranslations();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold">{t("Student.title")}</h1>
      <p>{t("Student.body")}</p>
      <p>
        <Link href="/estudiante/contexto" className="underline">
          {t("Student.contextLink")}
        </Link>
      </p>
      <p>
        <Link href="/estudiante/comparar" className="underline">
          {t("Student.comparisonLink")}
        </Link>
      </p>
      <p>
        <Link href="/estudiante/analisis" className="underline">
          {t("Student.analysisLink")}
        </Link>
      </p>
      <p>
        <Link href="/estudiante/propuestas" className="underline">
          {t("Student.proposalsLink")}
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
