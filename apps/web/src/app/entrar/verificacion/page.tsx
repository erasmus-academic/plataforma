import type { Metadata } from "next";
import { TwoFactorVerifyForm } from "../../../components/two-factor-verify-form";
import { safeNextPath } from "../../../lib/safe-redirect";

export const metadata: Metadata = { title: "Verificación en dos pasos" };

export default async function VerificacionPage({
  searchParams,
}: {
  searchParams: Promise<{ siguiente?: string | string[] }>;
}) {
  const { siguiente } = await searchParams;
  return <TwoFactorVerifyForm next={safeNextPath(siguiente)} />;
}
