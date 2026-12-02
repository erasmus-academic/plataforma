import { type Db, type DbTransaction, getDb } from "@ea/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { capture, extraction } from "../schema.ts";
import { assertHttpUrl, InvalidSourceUrlError } from "../url-safety.ts";

type PublicGuideOrigin = {
  title: string;
  capturedAt: Date;
  sourceUrl: string;
};

/** Project only public guide metadata from the editions' exact extractions. */
export async function listPublicGuideOrigins(
  extractionIds: string[],
  executor: Db | DbTransaction = getDb(),
) {
  const origins = new Map<string, PublicGuideOrigin>();
  if (extractionIds.length === 0) return origins;

  const rows = await executor
    .select({
      extractionId: extraction.id,
      title: sql<string | null>`${extraction.extractedFields}->>'title'`,
      capturedAt: capture.capturedAt,
      sourceUrl: capture.sourceUrl,
    })
    .from(extraction)
    .innerJoin(capture, eq(extraction.captureId, capture.id))
    .where(
      and(
        inArray(extraction.id, extractionIds),
        eq(capture.status, "downloaded"),
      ),
    );

  for (const { extractionId, title, capturedAt, sourceUrl } of rows) {
    if (!title?.trim()) continue;
    try {
      assertHttpUrl(sourceUrl);
    } catch (error) {
      if (error instanceof InvalidSourceUrlError) continue;
      throw error;
    }
    origins.set(extractionId, { title, capturedAt, sourceUrl });
  }
  return origins;
}
