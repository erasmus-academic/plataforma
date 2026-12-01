import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { and, desc, eq, inArray } from "drizzle-orm";
import { capture, captureReview, fetchAttempt, source } from "./schema.ts";

type Executor = Db | DbTransaction;

export type SourceKind = "html" | "pdf" | "index" | "sitemap";
export type SourceStatus = "active" | "paused" | "blocked" | "retired";
export type RobotsStatus =
  | "allowed"
  | "disallowed"
  | "missing"
  | "error"
  | "unknown";
export type TdmReservation = "none" | "reserved" | "unknown";
export type CaptureStatus =
  | "discovered"
  | "downloaded"
  | "extracted"
  | "in_review"
  | "published"
  | "unavailable"
  | "reserved";
export type CaptureReviewDecision = "in_review" | "approved" | "rejected";
export type FetchOutcome =
  | "downloaded"
  | "not_modified"
  | "unchanged"
  | "reserved"
  | "robots_disallowed"
  | "unavailable"
  | "retryable_error"
  | "failed";

export type SourceRecord = typeof source.$inferSelect;
export type CaptureRecord = typeof capture.$inferSelect;
export type CaptureReviewRecord = typeof captureReview.$inferSelect;
export type FetchAttemptRecord = typeof fetchAttempt.$inferSelect;

export class SourceNotFoundError extends Error {
  override name = "SourceNotFoundError";
  constructor() {
    super("source not found");
  }
}

export class CaptureNotFoundError extends Error {
  override name = "CaptureNotFoundError";
  constructor() {
    super("capture not found");
  }
}

export class InvalidSourceUrlError extends Error {
  override name = "InvalidSourceUrlError";
  constructor() {
    super("source url must be a valid http or https URL");
  }
}

export function assertHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new InvalidSourceUrlError();
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new InvalidSourceUrlError();
  }
  return parsed;
}

export type RegisterSourceInput = {
  institutionId: string;
  url: string;
  kind: SourceKind;
  connector: string;
  minIntervalSeconds?: number;
  legalNoticeUrl?: string | null;
  legalNoticeSummary?: string | null;
  tdmReservation?: TdmReservation;
};

/** Registers a new source in `sources.source`. */
export async function registerSource(
  input: RegisterSourceInput,
  executor: Executor = getDb(),
): Promise<SourceRecord> {
  assertHttpUrl(input.url);
  if (input.legalNoticeUrl) assertHttpUrl(input.legalNoticeUrl);
  const [row] = await executor
    .insert(source)
    .values({
      institutionId: input.institutionId,
      url: input.url,
      kind: input.kind,
      connector: input.connector,
      minIntervalSeconds: input.minIntervalSeconds ?? 5,
      legalNoticeUrl: input.legalNoticeUrl ?? null,
      legalNoticeSummary: input.legalNoticeSummary ?? null,
      tdmReservation: input.tdmReservation ?? "unknown",
    })
    .returning();
  if (!row) throw new Error("source insert returned no row");
  return row;
}

export async function getSourceById(
  sourceId: string,
  executor: Executor = getDb(),
): Promise<SourceRecord | null> {
  const [row] = await executor
    .select()
    .from(source)
    .where(eq(source.id, sourceId))
    .limit(1);
  return row ?? null;
}

const CONTENT_CAPTURE_STATUSES: CaptureStatus[] = [
  "downloaded",
  "extracted",
  "in_review",
  "published",
];

/** Latest capture with content (for ETag, Last-Modified and text-hash comparison). */
export async function getLatestContentCapture(
  sourceId: string,
  sourceUrl: string,
  executor: Executor = getDb(),
): Promise<CaptureRecord | null> {
  const [row] = await executor
    .select()
    .from(capture)
    .where(
      and(
        eq(capture.sourceId, sourceId),
        eq(capture.sourceUrl, sourceUrl),
        inArray(capture.status, CONTENT_CAPTURE_STATUSES),
      ),
    )
    .orderBy(desc(capture.capturedAt), desc(capture.createdAt))
    .limit(1);
  return row ?? null;
}

export async function listCapturesForSource(
  sourceId: string,
  executor: Executor = getDb(),
): Promise<CaptureRecord[]> {
  return executor
    .select()
    .from(capture)
    .where(eq(capture.sourceId, sourceId))
    .orderBy(desc(capture.capturedAt), desc(capture.createdAt));
}

export async function listFetchAttemptsForSource(
  sourceId: string,
  executor: Executor = getDb(),
): Promise<FetchAttemptRecord[]> {
  return executor
    .select()
    .from(fetchAttempt)
    .where(eq(fetchAttempt.sourceId, sourceId))
    .orderBy(desc(fetchAttempt.attemptedAt));
}

/** Records a review decision on a capture and advances its status when approved. */
export async function recordCaptureReview(
  input: {
    captureId: string;
    decision: CaptureReviewDecision;
    decidedBy?: string | null;
    notes?: string | null;
  },
  executor: Executor = getDb(),
): Promise<CaptureReviewRecord> {
  return executor.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: capture.id, sourceId: capture.sourceId })
      .from(capture)
      .where(eq(capture.id, input.captureId))
      .limit(1);
    if (!existing) throw new CaptureNotFoundError();

    const [review] = await tx
      .insert(captureReview)
      .values({
        captureId: input.captureId,
        decision: input.decision,
        decidedBy: input.decidedBy ?? null,
        notes: input.notes ?? null,
      })
      .returning();
    if (!review) throw new Error("capture_review insert returned no row");

    const nextStatus: CaptureStatus =
      input.decision === "approved" ? "published" : "in_review";
    await tx
      .update(capture)
      .set({ status: nextStatus })
      .where(eq(capture.id, input.captureId));

    await recordAuditEvent(
      {
        actorUserId: input.decidedBy ?? null,
        action: "source.capture_reviewed",
        subjectType: "capture",
        subjectId: input.captureId,
        metadata: {
          sourceId: existing.sourceId,
          decision: input.decision,
          status: nextStatus,
        },
      },
      tx,
    );

    return review;
  });
}
