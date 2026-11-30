import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SignInForm } from "../../components/sign-in-form";
import { safeNextPath } from "../../lib/safe-redirect";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SignIn");
  return { title: t("metaTitle") };
}

export default async function EntrarPage({
  searchParams,
}: {
  searchParams: Promise<{ siguiente?: string | string[] }>;
}) {
  const { siguiente } = await searchParams;
  return <SignInForm next={safeNextPath(siguiente)} />;
}
