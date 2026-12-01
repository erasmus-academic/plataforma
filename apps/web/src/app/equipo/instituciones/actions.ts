"use server";

import { type EntryKind, type SaveResult, saveEntry } from "@ea/institutions";
import { redirect } from "next/navigation";
import { requireAccess } from "../../../lib/access";
import {
  entryKinds,
  formFields,
  institutionsPath,
  manageInstitutions,
  sectionPath,
} from "./sections";

export async function saveInstitutionEntry(
  kind: EntryKind,
  id: string | null,
  _previous: SaveResult | null,
  data: FormData,
): Promise<SaveResult> {
  const actor = await requireAccess(manageInstitutions, institutionsPath);
  if (!entryKinds.includes(kind)) return { ok: false, error: "invalid" };
  const path = sectionPath(kind);
  const input = Object.fromEntries(
    formFields(kind).map(({ name }) => [name, data.get(name)]),
  );
  const result = await saveEntry(kind, id, input, actor.userId);
  if (!result.ok) return result;
  redirect(`${path}?guardado=1`);
}
