import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TwoFactorSetup } from "../../../components/two-factor-setup";
import { requireAccess } from "../../../lib/access";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("TwoFactorSetup");
  return { title: t("metaTitle") };
}

export default async function SeguridadPage({
  searchParams,
}: {
  searchParams: Promise<{ motivo?: string | string[] }>;
}) {
  const actor = await requireAccess(
    "account.security.manage",
    "/cuenta/seguridad",
  );
  const { motivo } = await searchParams;
  return (
    <TwoFactorSetup
      mfaEnabled={actor.mfaEnabled}
      teamReason={motivo === "equipo"}
    />
  );
}
