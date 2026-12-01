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
  const t = await getTranslations("AccountDeleted");
  return { title: t("metaTitle") };
}

export default async function CuentaEliminadaPage() {
  const t = await getTranslations("AccountDeleted");
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>{t("body")}</p>
        <p>
          <Link href="/" className="underline">
            {t("homeLink")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
