import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SignUpForm } from "../../components/sign-up-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SignUp");
  return { title: t("metaTitle") };
}

export default function RegistroPage() {
  return <SignUpForm />;
}
