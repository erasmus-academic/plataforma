import { getTranslations } from "next-intl/server";
import { RegisterCommands } from "../shell/command-palette";
import type { Command } from "../shell/commands";
import { destinationTabs } from "./destinations";
import { formatCredits } from "./hero";
import { matrixView } from "./matrix";
import type { StudentHome } from "./types";

/**
 * What the student home adds to the command palette (M6-07): its actions,
 * destinations, courses and each course in each destination. Built from the
 * same `StudentHome` the page shows, so the palette never reads anything
 * else; every command is a link the page already has.
 */
export async function HomeCommands({ home }: { home: StudentHome }) {
  const t = await getTranslations("StudentCommands");
  if (home.state === "sin_contexto") {
    return (
      <RegisterCommands
        commands={[
          {
            id: "action:complete-profile",
            group: "acciones",
            label: t("completeProfile"),
            href: "/estudiante/contexto",
          },
        ]}
      />
    );
  }
  if (home.state === "sin_asignaturas") {
    const commands: Command[] = [];
    if (home.originCatalogAvailable !== false) {
      commands.push({
        id: "action:choose-courses",
        group: "acciones",
        label: t("chooseCourses"),
        href: "/estudiante/asignaturas",
      });
    }
    return <RegisterCommands commands={commands} />;
  }
  if (home.state === "sin_destinos") {
    return (
      <RegisterCommands
        commands={[
          {
            id: "action:explore",
            group: "acciones",
            label: t("exploreDestinations"),
            href: "/estudiante/comparar",
          },
          {
            id: "action:edit-courses",
            group: "acciones",
            label: t("editCourses"),
            href: "/estudiante/asignaturas",
          },
        ]}
      />
    );
  }
  const status = await getTranslations("StudentHomeEvidence");
  const view = matrixView(home);
  const tabs = destinationTabs(home);
  const focus = home.destinations.find(
    (d) => d.institutionId === home.focus.destinationId,
  );
  const focusColumn = view.columns.findIndex((c) => c.current);
  const commands: Command[] = [];

  if (home.proposal && focus)
    commands.push({
      id: "action:draft",
      group: "acciones",
      label: t("openDraft", { destination: focus.name }),
      href: `/estudiante/propuestas/${home.proposal.draftId}`,
    });
  for (const d of home.destinations)
    if (!d.analysis)
      commands.push({
        id: `action:analyze:${d.institutionId}`,
        group: "acciones",
        label: t("analyze", { destination: d.name }),
        href: "/estudiante/analisis",
      });

  for (const tab of tabs) {
    const d = home.destinations.find((x) => x.institutionId === tab.id);
    commands.push({
      id: `destination:${tab.id}`,
      group: "destinos",
      label: tab.name,
      hint:
        tab.metric.kind === "resultado"
          ? t("destinationHint", {
              recommended: formatCredits(tab.metric.recommended),
              total: formatCredits(tab.metric.total),
            })
          : status("status", {
              value:
                tab.metric.kind === "parcial" ? "sin_evaluar" : tab.metric.kind,
            }),
      href: tab.href,
      keywords: d ? [d.code, d.country] : [],
    });
  }

  for (const row of view.rows) {
    const cell = row.cells[focusColumn];
    if (cell && focus)
      commands.push({
        id: `course:${row.courseId}`,
        group: "asignaturas",
        label: row.title,
        hint: t("courseHint", { destination: focus.name }),
        href: cell.href,
        keywords: [row.code],
        reveal: true,
      });
    row.cells.forEach((c, i) => {
      const column = view.columns[i];
      if (!column) return;
      commands.push({
        id: `cell:${row.courseId}:${column.id}`,
        group: "celdas",
        label: t("cell", { course: row.title, destination: column.name }),
        hint: status("status", { value: c.status }),
        href: c.href,
        keywords: [row.code],
        reveal: true,
      });
    });
  }

  return <RegisterCommands commands={commands} />;
}
