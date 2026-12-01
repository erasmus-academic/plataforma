import { getDb } from "@ea/db";
import { FileNotFoundError, type FileStore, getFileStore } from "@ea/files";
import { and, asc, count, desc, eq, isNull, or, sql } from "drizzle-orm";
import { lockCaptureOriginal } from "./capture-lock.ts";
import {
  getLatestExtractionForCapture,
  listFragmentsForExtraction,
} from "./extraction/service.ts";
import {
  getCapturePurge,
  latestCaptureReviewQuery,
  listCaptureReviews,
} from "./repository.ts";
import { capture, extraction, fetchAttempt, source } from "./schema.ts";

export function listSourceSummaries() {
  const db = getDb();
  const totals = db
    .select({ sourceId: capture.sourceId, total: count().as("total") })
    .from(capture)
    .groupBy(capture.sourceId)
    .as("totals");
  const latest = db
    .select({
      attemptedAt: fetchAttempt.attemptedAt,
      outcome: fetchAttempt.outcome,
    })
    .from(fetchAttempt)
    .where(eq(fetchAttempt.sourceId, source.id))
    .orderBy(desc(fetchAttempt.attemptedAt), desc(fetchAttempt.id))
    .limit(1)
    .as("latest_attempt");

  return db
    .select({
      source,
      lastAttempt: { attemptedAt: latest.attemptedAt, outcome: latest.outcome },
      captureCount: sql<number>`coalesce(${totals.total}, 0)`.mapWith(Number),
    })
    .from(source)
    .leftJoin(totals, eq(totals.sourceId, source.id))
    .leftJoinLateral(latest, sql`true`)
    .orderBy(asc(source.url), asc(source.id));
}

function latestExtractedFields() {
  return getDb()
    .select({ fields: extraction.extractedFields })
    .from(extraction)
    .where(eq(extraction.captureId, capture.id))
    .orderBy(desc(extraction.extractedAt), desc(extraction.id))
    .limit(1)
    .as("latest_extraction");
}

export function listReviewQueue() {
  const db = getDb();
  const review = latestCaptureReviewQuery(db);
  const latest = latestExtractedFields();
  return db
    .select({
      id: capture.id,
      institutionId: source.institutionId,
      url: capture.sourceUrl,
      capturedAt: capture.capturedAt,
      decision: review.decision,
      title: sql<string | null>`${latest.fields}->>'title'`,
    })
    .from(capture)
    .innerJoin(source, eq(source.id, capture.sourceId))
    .leftJoinLateral(review, sql`true`)
    .leftJoinLateral(latest, sql`true`)
    .where(
      and(
        eq(capture.status, "downloaded"),
        or(isNull(review.decision), eq(review.decision, "in_review")),
      ),
    )
    .orderBy(asc(capture.capturedAt), asc(capture.id));
}

export async function getReviewDetail(captureId: string) {
  return getDb().transaction(
    async (tx) => {
      const [record] = await tx
        .select({
          institutionId: source.institutionId,
          url: capture.sourceUrl,
          capturedAt: capture.capturedAt,
        })
        .from(capture)
        .innerJoin(source, eq(source.id, capture.sourceId))
        .where(
          and(eq(capture.id, captureId), eq(capture.status, "downloaded")),
        );
      if (!record) return null;
      const latest = await getLatestExtractionForCapture(captureId, tx);
      const fragments = latest
        ? await listFragmentsForExtraction(latest.id, tx)
        : [];
      return {
        ...record,
        extraction: latest,
        fragments: fragments.map(({ locator, ...fragment }) => ({
          ...fragment,
          // Source HTML IDs can contain personal identifiers. Keep the clean
          // section, page and offsets for fragments with these selectors.
          locator: locator.selector?.includes("#")
            ? { ...locator, selector: null }
            : locator,
        })),
        reviews: await listCaptureReviews(captureId, tx),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

type OriginalUnavailable = "purged" | "unavailable" | "missing";

/** The key comes from the capture, never from a caller. The retention mark
 * takes precedence even if bytes are restored in storage. */
async function withReviewOriginal<T>(
  captureId: string,
  read: (key: string) => Promise<T>,
): Promise<T | OriginalUnavailable> {
  return getDb().transaction(async (tx) => {
    const [record] = await tx
      .select({ key: capture.fileKey })
      .from(capture)
      .where(and(eq(capture.id, captureId), eq(capture.status, "downloaded")));
    if (!record) return "missing";
    const key = record.key;
    if (!key || !/^captures\/[0-9a-f]{64}$/.test(key)) return "unavailable";
    await lockCaptureOriginal(tx, key);
    if (await getCapturePurge(captureId, tx)) return "purged";

    try {
      return await read(key);
    } catch (error) {
      if (error instanceof FileNotFoundError) return "unavailable";
      throw error;
    }
  });
}

export function getReviewOriginalStatus(
  captureId: string,
  files?: Pick<FileStore, "exists">,
) {
  return withReviewOriginal(captureId, async (key) => {
    const store = files ?? reviewFileStore();
    return (await store?.exists(key))
      ? ("available" as const)
      : ("unavailable" as const);
  });
}

function reviewFileStore() {
  // Some web environments have only the public guide link configured.
  return process.env.FILES_DRIVER ? getFileStore() : null;
}

export function readReviewOriginal(
  captureId: string,
  files?: Pick<FileStore, "get">,
) {
  return withReviewOriginal(captureId, async (key) => {
    const store = files ?? reviewFileStore();
    return store ? await store.get(key) : ("unavailable" as const);
  });
}

/** Aggregate by the issuer and exact extracted code. Without an extracted
 * code a capture contributes only to its institution's totals. */
export async function listCaptureCoverage() {
  const db = getDb();
  const review = latestCaptureReviewQuery(db);
  const latest = latestExtractedFields();
  const code = sql<string | null>`${latest.fields}->>'code'`;
  return db
    .select({
      institutionId: source.institutionId,
      code,
      downloaded: count(),
      inReview:
        sql<number>`count(*) filter (where ${review.decision} = 'in_review')`.mapWith(
          Number,
        ),
      rejected:
        sql<number>`count(*) filter (where ${review.decision} = 'rejected')`.mapWith(
          Number,
        ),
    })
    .from(capture)
    .innerJoin(source, eq(source.id, capture.sourceId))
    .leftJoinLateral(review, sql`true`)
    .leftJoinLateral(latest, sql`true`)
    .where(eq(capture.status, "downloaded"))
    .groupBy(source.institutionId, code);
}

export function listActiveSourceCounts() {
  return getDb()
    .select({ institutionId: source.institutionId, total: count() })
    .from(source)
    .where(eq(source.status, "active"))
    .groupBy(source.institutionId);
}
