import type { DbTransaction } from "@ea/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { latestCaptureReviewQuery } from "./repository.ts";
import { capture, extraction, fetchAttempt, source } from "./schema.ts";

const code = sql<string | null>`${extraction.extractedFields}->>'code'`;
const hashes = {
  fileHash: capture.fileSha256,
  textHash: capture.normalizedTextSha256,
  normalizer: capture.normalizerVersion,
};

/** Projects the persisted lifecycle of the requested URLs without reading original files. */
export function listGuideCaptureEvidence(
  urls: readonly string[],
  db: DbTransaction,
) {
  const review = latestCaptureReviewQuery(db);
  const latestExtraction = db
    .select({ id: extraction.id, code: code.as("code") })
    .from(extraction)
    .where(eq(extraction.captureId, capture.id))
    .orderBy(desc(extraction.extractedAt), desc(extraction.id))
    .limit(1)
    .as("latest_guide_extraction");
  const latestCapture = db
    .select({ id: capture.id })
    .from(capture)
    .where(eq(capture.sourceId, source.id))
    .orderBy(
      desc(sql`${capture.status} = 'downloaded'`),
      desc(capture.capturedAt),
      desc(capture.id),
    )
    .limit(1)
    .as("guide_capture");
  const lastAttempt = db
    .select({ outcome: fetchAttempt.outcome })
    .from(fetchAttempt)
    .where(eq(fetchAttempt.sourceId, source.id))
    .orderBy(desc(fetchAttempt.attemptedAt), desc(fetchAttempt.id))
    .limit(1)
    .as("last_guide_attempt");

  return db
    .select({
      url: source.url,
      sourceId: source.id,
      institutionId: source.institutionId,
      connector: source.connector,
      sourceStatus: source.status,
      lastAttempt: lastAttempt.outcome,
      capture: {
        captureId: capture.id,
        captureStatus: capture.status,
        ...hashes,
        extractionId: latestExtraction.id,
        extractedCode: latestExtraction.code,
        reviewDecision: review.decision,
      },
    })
    .from(source)
    .leftJoinLateral(latestCapture, sql`true`)
    .leftJoin(capture, eq(capture.id, latestCapture.id))
    .leftJoinLateral(latestExtraction, sql`true`)
    .leftJoinLateral(review, sql`true`)
    .leftJoinLateral(lastAttempt, sql`true`)
    .where(inArray(source.url, urls));
}

/** Evidence for the exact extraction behind each published catalogue edition. */
export function listGuideEditionEvidence(
  ids: readonly string[],
  db: DbTransaction,
) {
  const review = latestCaptureReviewQuery(db);
  return db
    .select({
      extractionId: extraction.id,
      captureId: capture.id,
      institutionId: source.institutionId,
      connector: source.connector,
      code,
      ...hashes,
      reviewed: sql<boolean>`coalesce(${review.decision} = 'published' and ${review.decidedAt} >= ${extraction.extractedAt}, false)`,
    })
    .from(extraction)
    .innerJoin(capture, eq(capture.id, extraction.captureId))
    .innerJoin(source, eq(source.id, capture.sourceId))
    .leftJoinLateral(review, sql`true`)
    .where(and(inArray(extraction.id, ids), eq(capture.status, "downloaded")));
}
