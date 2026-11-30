import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TwoFactorVerifyForm } from "../../../components/two-factor-verify-form";
import { safeNextPath } from "../../../lib/safe-redirect";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("TwoFactorVerify");
  return { title: t("metaTitle") };
}

export default async function VerificacionPage({
  searchParams,
}: {
  searchParams: Promise<{ siguiente?: string | string[] }>;
}) {
  const { siguiente } = await searchParams;
  return <TwoFactorVerifyForm next={safeNextPath(siguiente)} />;
}
