import type { Metadata } from "next";
import { TwoFactorSetup } from "../../../components/two-factor-setup";
import { requireAccess } from "../../../lib/access";

export const metadata: Metadata = { title: "Seguridad de la cuenta" };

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
