import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { type FileStore, getFileStore } from "@ea/files";
import { asc, desc, eq } from "drizzle-orm";
import {
  CaptureNotFoundError,
  type CaptureReviewRecord,
  type CaptureStatus,
} from "../repository.ts";
import { capture, captureReview, extraction, fragment } from "../schema.ts";
import { extractDocument } from "./extractor.ts";
import type { ConnectorExtractionProfile, ExtractionOutput } from "./types.ts";

type Executor = Db | DbTransaction;

export type ExtractionRecord = typeof extraction.$inferSelect;
export type FragmentRecord = typeof fragment.$inferSelect;

export class CaptureNotExtractableError extends Error {
  override name = "CaptureNotExtractableError";
  constructor(status: CaptureStatus, hasFile: boolean) {
    super(
      `capture cannot be extracted (status="${status}", hasFile=${String(hasFile)})`,
    );
  }
}

export type ExtractCaptureInput = {
  captureId: string;
  profile: ConnectorExtractionProfile;
  files?: FileStore;
};

export type ExtractCaptureResult = {
  extraction: ExtractionRecord;
  fragments: FragmentRecord[];
  review: CaptureReviewRecord | null;
  output: ExtractionOutput;
};

/**
 * Extracts structured fields and PII-free citable fragments from a stored
 * capture, saving immutable rows in `sources.extraction` and `sources.fragment`.
 * When the quality report flags missing or doubtful critical fields, appends an
 * `in_review` row in `sources.capture_review` without mutating `sources.capture`.
 */
export async function extractCapture(
  input: ExtractCaptureInput,
  executor: Executor = getDb(),
): Promise<ExtractCaptureResult> {
  const [cap] = await executor
    .select()
    .from(capture)
    .where(eq(capture.id, input.captureId))
    .limit(1);

  if (!cap) throw new CaptureNotFoundError();
  if (cap.status !== "downloaded" || !cap.fileKey) {
    throw new CaptureNotExtractableError(cap.status, cap.fileKey !== null);
  }

  const files = input.files ?? getFileStore();
  const bytes = await files.get(cap.fileKey);
  const output = await extractDocument(
    { bytes, contentType: cap.contentType },
    input.profile,
  );

  return executor.transaction(async (tx) => {
    const [extractionRow] = await tx
      .insert(extraction)
      .values({
        captureId: cap.id,
        extractorVersion: output.extractorVersion,
        profileId: output.profileId,
        extractedFields: output.fields,
        qualityReport: output.qualityReport,
        piiRemovedCount: output.pii.totalRemoved,
        piiBreakdown: output.pii.breakdown,
      })
      .returning();

    if (!extractionRow) {
      throw new Error("extraction insert returned no row");
    }

    let fragmentRows: FragmentRecord[] = [];
    if (output.fragments.length > 0) {
      fragmentRows = await tx
        .insert(fragment)
        .values(
          output.fragments.map((frag) => ({
            extractionId: extractionRow.id,
            captureId: cap.id,
            field: frag.field,
            orderIndex: frag.orderIndex,
            text: frag.text,
            locator: frag.locator,
          })),
        )
        .returning();
    }

    let reviewRow: CaptureReviewRecord | null = null;
    if (output.qualityReport.needsReview) {
      const [insertedReview] = await tx
        .insert(captureReview)
        .values({
          captureId: cap.id,
          decision: "in_review",
          decidedBy: null,
          notes: `extraction_quality: ${output.qualityReport.reasons.join(", ")}`,
        })
        .returning();
      reviewRow = insertedReview ?? null;
    }

    await recordAuditEvent(
      {
        actorUserId: null,
        action: "source.capture_extracted",
        subjectType: "capture",
        subjectId: cap.id,
        metadata: {
          sourceId: cap.sourceId,
          extractionId: extractionRow.id,
          profileId: output.profileId,
          fragmentCount: fragmentRows.length,
          piiRemovedCount: output.pii.totalRemoved,
          needsReview: output.qualityReport.needsReview,
        },
      },
      tx,
    );

    return {
      extraction: extractionRow,
      fragments: fragmentRows,
      review: reviewRow,
      output,
    };
  });
}

export async function getLatestExtractionForCapture(
  captureId: string,
  executor: Executor = getDb(),
): Promise<ExtractionRecord | null> {
  const [row] = await executor
    .select()
    .from(extraction)
    .where(eq(extraction.captureId, captureId))
    .orderBy(desc(extraction.extractedAt), desc(extraction.id))
    .limit(1);
  return row ?? null;
}

export async function listExtractionsForCapture(
  captureId: string,
  executor: Executor = getDb(),
): Promise<ExtractionRecord[]> {
  return executor
    .select()
    .from(extraction)
    .where(eq(extraction.captureId, captureId))
    .orderBy(desc(extraction.extractedAt), desc(extraction.id));
}

export async function listFragmentsForExtraction(
  extractionId: string,
  executor: Executor = getDb(),
): Promise<FragmentRecord[]> {
  return executor
    .select()
    .from(fragment)
    .where(eq(fragment.extractionId, extractionId))
    .orderBy(asc(fragment.orderIndex));
}
