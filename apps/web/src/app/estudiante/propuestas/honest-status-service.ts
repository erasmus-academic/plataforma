import { getDestinationAnalysis } from "@ea/engine";
import type { Actor } from "@ea/identity";
import { analysisIdsOf, withHonestStatuses } from "./honest-status";

/**
 * Reads, with the student's own authorisation, the analyses the blocks of a
 * draft request point to, and returns the request with honest statuses
 * (decision 4). An analysis the student cannot read counts as unknown, so
 * its blocks are «sin_evaluar».
 */
export async function honestDraftBody(
  actor: Actor,
  body: unknown,
): Promise<unknown> {
  const results = await Promise.all(
    analysisIdsOf(body).map((id) => getDestinationAnalysis(actor, id)),
  );
  const analyses = new Map(
    results.flatMap((r) =>
      r.ok ? [[r.analysis.id, r.analysis] as const] : [],
    ),
  );
  return withHonestStatuses(body, analyses);
}
