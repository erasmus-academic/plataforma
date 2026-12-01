import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAccess } from "../../../../lib/access";
import { RegistryPage, type SearchParams } from "../registry-page";
import {
  entryKinds,
  institutionsPath,
  manageInstitutions,
  sections,
} from "../sections";

type Props = {
  params: Promise<{ seccion: string }>;
  searchParams: Promise<SearchParams>;
};

function findSection(slug: string) {
  return entryKinds.find((kind) => sections[kind] === slug);
}

export async function generateMetadata({ params }: Props) {
  const kind = findSection((await params).seccion);
  const t = await getTranslations("InstitutionSections");
  return { title: t(`${kind ?? "institution"}`) };
}

export default async function InstitutionsSectionPage({
  params,
  searchParams,
}: Props) {
  const { seccion } = await params;
  const kind = findSection(seccion);
  const path = kind
    ? `${institutionsPath}/${sections[kind]}`
    : institutionsPath;
  await requireAccess(manageInstitutions, path);
  if (!kind || kind === "institution") notFound();
  return <RegistryPage kind={kind} query={await searchParams} />;
}
