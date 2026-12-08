import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { requireAccess } from "../../lib/access";
import { getStudentHome } from "./_home/get-student-home";
import { HomeAlerts } from "./_home/home-alerts";
import { HomeDestinations } from "./_home/home-destinations";
import { HomeHero } from "./_home/home-hero";
import { HomeMatrix } from "./_home/home-matrix";
import { HomeNotice, HomeProposal } from "./_home/home-proposal";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Student");
  return { title: t("metaTitle") };
}

function single(value: string | string[] | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Student home (M6-04). `?destino=` and `?asignatura=` only choose among the
 * student's own destinations and courses (getStudentHome ignores the rest).
 * Built block by block (ficha, section 5): headline and next step, alerts,
 * destinations and balance, matrix and evidence, deadlines and proposal, and
 * the fixed notice, which is always last.
 */
export default async function EstudiantePage({
  searchParams,
}: {
  searchParams: Promise<{
    destino?: string | string[];
    asignatura?: string | string[];
  }>;
}) {
  const actor = await requireAccess("student.area.enter", "/estudiante");
  const query = await searchParams;
  const now = new Date();
  const home = await getStudentHome(
    actor,
    {
      destinationId: single(query.destino),
      courseId: single(query.asignatura),
    },
    now,
  );
  return (
    <div className="flex flex-col gap-8">
      <HomeHero home={home} now={now} />
      <HomeAlerts home={home} />
      <HomeDestinations home={home} />
      <HomeMatrix home={home} />
      <HomeProposal home={home} />
      <HomeNotice />
    </div>
  );
}
