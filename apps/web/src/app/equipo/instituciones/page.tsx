import { getTranslations } from "next-intl/server";
import { requireAccess } from "../../../lib/access";
import { RegistryPage, type SearchParams } from "./registry-page";
import { institutionsPath, manageInstitutions } from "./sections";

export async function generateMetadata() {
  const t = await getTranslations("InstitutionSections");
  return { title: t("institution") };
}

export default async function InstitutionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAccess(manageInstitutions, institutionsPath);
  return <RegistryPage kind="institution" query={await searchParams} />;
}
