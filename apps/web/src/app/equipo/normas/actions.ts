"use server";

import { type SaveResult, saveRule } from "@ea/institutions";
import { redirect } from "next/navigation";
import { requireAccess } from "../../../lib/access";

export async function saveInstitutionRule(
  previousId: string | null,
  _previous: SaveResult | null,
  data: FormData,
): Promise<SaveResult> {
  const actor = await requireAccess("team.rules.manage", "/equipo/normas");
  const rawParams = data.get("params");
  let params: unknown;
  try {
    if (typeof rawParams !== "string" || rawParams.length > 50_000)
      return { ok: false, error: "invalid" };
    params = JSON.parse(rawParams);
  } catch {
    return { ok: false, error: "invalid" };
  }
  const result = await saveRule(
    previousId,
    { ...Object.fromEntries(data), params },
    actor.userId,
  );
  if (!result.ok) return result;
  redirect("/equipo/normas?guardado=1");
}
