import { getTranslations } from "next-intl/server";
import { RegisterCommands } from "../../shell/command-palette";
import type { Command } from "../../shell/commands";
import { type ExplorerView, explorerHref } from "./explorer";

/**
 * What the Explorer adds to the command palette (M6-10, block 3): every
 * destination of the offer, whatever the filters, which opens its detail
 * (the bottom sheet on a phone), and the «Solo en estudio» filter. The
 * palette only holds links (M6-07): adding to «en estudio» stays on the
 * bookmark of the card and of the detail.
 */
export async function ExplorerCommands({
  all,
  path,
}: {
  /** The Explorer without search or filters, so every destination is here. */
  all: ExplorerView;
  path: string;
}) {
  const t = await getTranslations("StudentCommands");
  const e = await getTranslations("StudentExplorer");
  const commands: Command[] = [
    {
      id: "action:explorer-study",
      group: "acciones",
      label: t("explorerStudyFilter"),
      href: explorerHref(path, all.query, {
        filters: ["estudio"],
        selected: null,
      }),
    },
  ];
  for (const row of all.rows)
    commands.push({
      id: `explorer:${row.id}`,
      group: "destinos",
      label: row.name,
      hint: t("explorerDestinationHint", {
        places:
          row.status === "sin_oferta"
            ? e("noOffer")
            : e("places", { count: row.places }),
        status: e("status", { value: row.status }),
        inStudy: row.inStudy ? "yes" : "no",
      }),
      href: row.href,
      keywords: [row.code, row.country],
      reveal: true,
    });
  return <RegisterCommands commands={commands} />;
}
