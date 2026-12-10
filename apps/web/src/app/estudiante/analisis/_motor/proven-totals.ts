import { listEditionSnapshotsByIds } from "@ea/catalog";
import { type AnalysisDetailRecord, getDestinationAnalysis } from "@ea/engine";
import type { Actor } from "@ea/identity";
import type { StudentContextRecord } from "@ea/mobility";
import { verifiedOriginTotal } from "./header";
import { latestByDestination } from "./list";

/**
 * The origin total each latest analysis with a result can prove (D20): the
 * editions the analysis recorded and a selection unchanged since. Keyed by
 * analysis id; null when it cannot be proven. Used wherever a list shows
 * «recomendados / total» (Tus análisis, Explorador). Never today's total.
 */
export async function provenTotalsFor(
  actor: Actor,
  analyses: readonly AnalysisDetailRecord[],
  context: StudentContextRecord | null,
): Promise<Map<string, { credits: string; system: string } | null>> {
  if (!context) return new Map();
  const withResult = [...latestByDestination(analyses).values()].filter(
    (a) =>
      (a.status === "completed" || a.status === "needs_review") && !a.isPartial,
  );
  const details = await Promise.all(
    withResult.map((a) => getDestinationAnalysis(actor, a.id)),
  );
  const proven = details.flatMap((r) => (r.ok ? [r.analysis] : []));
  const editions = await listEditionSnapshotsByIds(
    proven.flatMap((a) => [
      ...a.blocks.flatMap((b) => b.originCourseEditionIds),
      ...(a.inputEditionIds ?? []),
    ]),
  );
  return new Map(
    proven.map((a) => [
      a.id,
      verifiedOriginTotal({ analysis: a, editions, originContext: context }),
    ]),
  );
}
