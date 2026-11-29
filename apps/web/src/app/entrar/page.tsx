import type { Metadata } from "next";
import { SignInForm } from "../../components/sign-in-form";
import { safeNextPath } from "../../lib/safe-redirect";

export const metadata: Metadata = { title: "Entrar" };

export default async function EntrarPage({
  searchParams,
}: {
  searchParams: Promise<{ siguiente?: string | string[] }>;
}) {
  const { siguiente } = await searchParams;
  return <SignInForm next={safeNextPath(siguiente)} />;
}
