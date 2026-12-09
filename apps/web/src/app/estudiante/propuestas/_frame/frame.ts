import { sumExactCredits } from "@ea/engine";
import type { ProposalBlock } from "@ea/mobility";
import { exactDifference, type Sign } from "../../_home/destinations";
import { formatAcademicYear } from "../../_home/hero";

/**
 * Frame of «Mis propuestas» (M6-11, block 1; ficha sections 2 and 3, canvas
 * `Propuestas.dc.html`): route, title, one tab per destination, where the
 * draft stands against its last immutable version, and the exact balance of
 * origin and destination credits. Pure: everything comes from the student's
 * own drafts and versions, already authorised.
 */

type Draft = {
  id: string;
  title: string;
  academicYear: string | null;
  destinationInstitutionId: string;
  updatedAt: Date;
  blocks: readonly Pick<ProposalBlock, "originItems" | "destinationItems">[];
};

type Version = {
  id: string;
  destinationInstitutionId: string;
  versionNumber: number;
  createdAt: Date;
};

export type ProposalFrameInput = {
  draft: Draft;
  drafts: readonly Draft[];
  versions: readonly Version[];
  institutions: readonly { id: string; name: string }[];
};

export type ProposalTab = {
  draftId: string;
  destination: string;
  href: string;
  current: boolean;
  /** Immutable versions saved for this destination. */
  versions: number;
};

/** Where the draft stands against its last version. */
export type DraftState =
  | { kind: "sin_versiones" }
  | { kind: "sin_guardar"; base: number }
  | { kind: "guardado"; version: number };

export type ProposalBalance =
  | {
      kind: "exacto";
      origin: string;
      destination: string;
      difference: { sign: Sign; value: string };
      system: string;
    }
  /** Credits in more than one system: no sum across them. */
  | { kind: "sistemas_mezclados" }
  | { kind: "vacio" };

export type ProposalFrame = {
  /** «2026/27», when the draft has a year. */
  academicYear: string | null;
  title: string;
  destination: string;
  tabs: ProposalTab[];
  state: DraftState;
  balance: ProposalBalance;
  /** For «PDF NO OFICIAL»: only a saved version can be exported. */
  lastVersion: { id: string; number: number } | null;
  /** Saved versions of destinations whose draft was deleted. */
  deletedVersions: number;
};

const draftHref = (id: string) => `/estudiante/propuestas/${id}`;

function balanceOf(blocks: Draft["blocks"]): ProposalBalance {
  const origin = blocks.flatMap((b) => b.originItems);
  const destination = blocks.flatMap((b) => b.destinationItems);
  if (origin.length === 0 && destination.length === 0) return { kind: "vacio" };
  const systems = new Set(
    [...origin, ...destination].map((i) => i.creditsSystem),
  );
  const [system] = [...systems];
  if (systems.size !== 1 || !system) return { kind: "sistemas_mezclados" };
  const sum = (items: typeof origin) =>
    items.length ? sumExactCredits(items.map((i) => i.creditsValue)) : "0";
  const o = sum(origin);
  const d = sum(destination);
  return {
    kind: "exacto",
    origin: o,
    destination: d,
    difference: exactDifference(d, o),
    system,
  };
}

export function proposalFrame(input: ProposalFrameInput): ProposalFrame {
  const { draft } = input;
  const name = new Map(input.institutions.map((i) => [i.id, i.name]));
  const versionsOf = (destinationId: string) =>
    input.versions
      .filter((v) => v.destinationInstitutionId === destinationId)
      .sort((a, b) => a.versionNumber - b.versionNumber);

  // One tab per destination: its most recently edited draft.
  const byDestination = new Map<string, Draft>();
  for (const d of [...input.drafts].sort(
    (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
  ))
    if (!byDestination.has(d.destinationInstitutionId))
      byDestination.set(d.destinationInstitutionId, d);
  byDestination.set(draft.destinationInstitutionId, draft);
  const tabs = [...byDestination.values()]
    .map((d) => ({
      draftId: d.id,
      destination: name.get(d.destinationInstitutionId) ?? "",
      href: draftHref(d.id),
      current: d.id === draft.id,
      versions: versionsOf(d.destinationInstitutionId).length,
    }))
    .sort((a, b) => a.destination.localeCompare(b.destination, "es"));

  const own = versionsOf(draft.destinationInstitutionId);
  const last = own.at(-1) ?? null;
  const state: DraftState = !last
    ? { kind: "sin_versiones" }
    : draft.updatedAt > last.createdAt
      ? { kind: "sin_guardar", base: last.versionNumber }
      : { kind: "guardado", version: last.versionNumber };

  return {
    academicYear: draft.academicYear
      ? formatAcademicYear(draft.academicYear)
      : null,
    title: draft.title,
    destination: name.get(draft.destinationInstitutionId) ?? "",
    tabs,
    state,
    balance: balanceOf(draft.blocks),
    lastVersion: last ? { id: last.id, number: last.versionNumber } : null,
    deletedVersions: input.versions.filter(
      (v) => !byDestination.has(v.destinationInstitutionId),
    ).length,
  };
}

/** `/estudiante/propuestas` opens the draft edited last (decision 7). */
export function latestDraftId(
  drafts: readonly Pick<Draft, "id" | "updatedAt">[],
): string | null {
  return (
    [...drafts].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0]
      ?.id ?? null
  );
}
