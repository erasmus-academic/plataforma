import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../../components/ui/card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("CheckEmail");
  return { title: t("metaTitle") };
}

export default async function RevisaTuCorreoPage() {
  const t = await getTranslations("CheckEmail");
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>{t("body")}</p>
        <p>
          <Link href="/entrar" className="underline">
            {t("signInLink")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
