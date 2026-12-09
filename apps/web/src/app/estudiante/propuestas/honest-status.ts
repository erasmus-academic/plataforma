import type { AnalysisBlockStatus } from "@ea/engine";

/**
 * Honest statuses of the blocks of a draft (M6-11, decision 4 of the ficha).
 * A student does not choose a block's status:
 *
 * - a block from the engine keeps the status of its block in that analysis
 *   (draft blocks reuse the analysis block id), «sin_evaluar» when the
 *   analysis ran without AI;
 * - a block added by hand, or whose analysis block cannot be found, is
 *   «sin_evaluar».
 *
 * Applied by the draft API before saving, so a request can never mark a
 * block «recomendada» that the engine did not recommend.
 */

type Analysis = {
  id: string;
  isPartial: boolean;
  blocks: readonly { id: string; status: AnalysisBlockStatus }[];
};

export function honestStatus(
  block: { id: string; analysisId: string | null },
  analyses: ReadonlyMap<string, Analysis>,
): AnalysisBlockStatus {
  if (!block.analysisId) return "sin_evaluar";
  const analysis = analyses.get(block.analysisId);
  const source = analysis?.blocks.find((b) => b.id === block.id);
  if (!analysis || !source || analysis.isPartial) return "sin_evaluar";
  return source.status;
}

/** Analysis ids the blocks of a request body point to (shape not trusted). */
export function analysisIdsOf(body: unknown): string[] {
  const blocks = (body as { blocks?: unknown })?.blocks;
  if (!Array.isArray(blocks)) return [];
  return [
    ...new Set(
      blocks
        .map((b) => (b as { analysisId?: unknown })?.analysisId)
        .filter((id): id is string => typeof id === "string" && id !== ""),
    ),
  ];
}

/**
 * The request body with each block's status replaced by its honest one.
 * Anything that is not a well-formed block is left as it is for the draft
 * validation to reject.
 */
export function withHonestStatuses(
  body: unknown,
  analyses: ReadonlyMap<string, Analysis>,
): unknown {
  if (!body || typeof body !== "object") return body;
  const blocks = (body as { blocks?: unknown }).blocks;
  if (!Array.isArray(blocks)) return body;
  return {
    ...body,
    blocks: blocks.map((b) => {
      if (!b || typeof b !== "object") return b;
      const { id, analysisId } = b as { id?: unknown; analysisId?: unknown };
      if (typeof id !== "string") return b;
      return {
        ...b,
        status: honestStatus(
          {
            id,
            analysisId: typeof analysisId === "string" ? analysisId : null,
          },
          analyses,
        ),
      };
    }),
  };
}
