import { createHash } from "node:crypto";
import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { course, courseEdition, courseEditionEmbedding } from "./schema.ts";
import { CatalogError, id, nonBlank } from "./validation.ts";

export type CourseEditionEmbeddingRecord =
  typeof courseEditionEmbedding.$inferSelect;

export type CourseEditionEmbeddingSource = {
  editionId: string;
  courseId: string;
  code: string;
  title: string;
  academicYear: string;
  contents: string | null;
  learningOutcomes: string | null;
};

export type StoreCourseEditionEmbeddingInput = {
  courseEditionId: string;
  modelVersion: string;
  contentHash: string;
  embedding: readonly number[];
  actorUserId?: string | null;
};

export type StoreCourseEditionEmbeddingResult = {
  record: CourseEditionEmbeddingRecord;
  created: boolean;
};

const hashSchema = z.string().regex(/^[0-9a-f]{64}$/);
const storeEmbeddingSchema = z.object({
  courseEditionId: id,
  modelVersion: nonBlank,
  contentHash: hashSchema,
});

/**
 * Builds the canonical, deterministic, PII-free academic text used to embed a
 * published course edition (I2-05a, ADR-020).
 */
export function buildEditionEmbeddingText(
  edition: Pick<
    CourseEditionEmbeddingSource,
    "title" | "contents" | "learningOutcomes"
  >,
): string {
  const parts = [
    edition.title.trim(),
    edition.contents?.trim() ?? "",
    edition.learningOutcomes?.trim() ?? "",
  ].filter((part) => part.length > 0);
  return parts.join("\n\n").normalize("NFC");
}

/**
 * SHA-256 hex digest of the canonical syllabus embedding input text.
 */
export function computeEditionEmbeddingContentHash(text: string): string {
  return createHash("sha256")
    .update(text.normalize("NFC"), "utf8")
    .digest("hex");
}

/**
 * Validates that an embedding vector is non-empty, finite, and non-zero, then
 * returns its L2-normalized deterministic representation rounded to 6 decimals.
 */
export function normalizeEmbeddingVector(vector: readonly number[]): number[] {
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new CatalogError("embedding_invalid");
  }
  let sumSquares = 0;
  for (const component of vector) {
    if (typeof component !== "number" || !Number.isFinite(component)) {
      throw new CatalogError("embedding_invalid");
    }
    sumSquares += component * component;
  }
  const norm = Math.sqrt(sumSquares);
  if (!Number.isFinite(norm) || norm <= 0) {
    throw new CatalogError("embedding_invalid");
  }
  return vector.map(
    (component) => Math.round((component / norm) * 1_000_000) / 1_000_000,
  );
}

/**
 * Reads a single published course edition with its canonical syllabus text
 * fields for offline/publication-time embedding indexing.
 */
export async function getPublishedEditionForEmbedding(
  editionId: string,
  executor: Db | DbTransaction = getDb(),
): Promise<CourseEditionEmbeddingSource | null> {
  const parsedId = id.parse(editionId);
  const [row] = await executor
    .select({
      editionId: courseEdition.id,
      courseId: courseEdition.courseId,
      code: course.code,
      title: course.title,
      academicYear: courseEdition.academicYear,
      contents: courseEdition.contents,
      learningOutcomes: courseEdition.learningOutcomes,
    })
    .from(courseEdition)
    .innerJoin(course, eq(courseEdition.courseId, course.id))
    .where(
      and(
        eq(courseEdition.id, parsedId),
        eq(courseEdition.status, "published"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * Persists a versioned syllabus embedding for a published course edition.
 *
 * - Rejects missing or unpublished editions (`edition_missing` /
 *   `edition_not_published`).
 * - Idempotent on `(courseEditionId, modelVersion)`: returns `{ created: false }`
 *   when an identical `(contentHash, dimensions)` row already exists, and throws
 *   `CatalogError("embedding_conflict")` if stored metadata disagrees.
 * - Never writes vector values or PII into `audit.event`.
 */
export async function storeCourseEditionEmbedding(
  input: StoreCourseEditionEmbeddingInput,
  executor: Db | DbTransaction = getDb(),
): Promise<StoreCourseEditionEmbeddingResult> {
  const parsed = storeEmbeddingSchema.parse({
    courseEditionId: input.courseEditionId,
    modelVersion: input.modelVersion.trim(),
    contentHash: input.contentHash,
  });
  const normalizedVector = normalizeEmbeddingVector(input.embedding);

  return executor.transaction(async (tx) => {
    const [edition] = await tx
      .select({ id: courseEdition.id, status: courseEdition.status })
      .from(courseEdition)
      .where(eq(courseEdition.id, parsed.courseEditionId))
      .limit(1);
    if (!edition) {
      throw new CatalogError("edition_missing");
    }
    if (edition.status !== "published") {
      throw new CatalogError("edition_not_published");
    }

    const [inserted] = await tx
      .insert(courseEditionEmbedding)
      .values({
        courseEditionId: parsed.courseEditionId,
        modelVersion: parsed.modelVersion,
        contentHash: parsed.contentHash,
        dimensions: normalizedVector.length,
        embedding: normalizedVector,
      })
      .onConflictDoNothing({
        target: [
          courseEditionEmbedding.courseEditionId,
          courseEditionEmbedding.modelVersion,
        ],
      })
      .returning();

    if (inserted) {
      await recordAuditEvent(
        {
          actorUserId: input.actorUserId ?? null,
          action: "catalog.edition_embedding_stored",
          subjectType: "course_edition",
          subjectId: parsed.courseEditionId,
          metadata: {
            modelVersion: parsed.modelVersion,
            dimensions: normalizedVector.length,
          },
        },
        tx,
      );
      return { record: inserted, created: true };
    }

    const [existing] = await tx
      .select()
      .from(courseEditionEmbedding)
      .where(
        and(
          eq(courseEditionEmbedding.courseEditionId, parsed.courseEditionId),
          eq(courseEditionEmbedding.modelVersion, parsed.modelVersion),
        ),
      )
      .limit(1);
    if (!existing) {
      throw new Error("Course edition embedding conflict returned no row");
    }
    if (
      existing.contentHash !== parsed.contentHash ||
      existing.dimensions !== normalizedVector.length
    ) {
      throw new CatalogError("embedding_conflict");
    }
    return { record: existing, created: false };
  });
}

/**
 * Batch-reads stored embeddings for the given course edition IDs and model
 * version in a single query, enabling zero-external-call retrieval during
 * analysis (I2-05a, ADR-020).
 */
export async function listCourseEditionEmbeddings(
  editionIds: readonly string[],
  modelVersion: string,
  executor: Db | DbTransaction = getDb(),
): Promise<Map<string, CourseEditionEmbeddingRecord>> {
  const uniqueIds = [...new Set(editionIds)].map((entry) => id.parse(entry));
  const normalizedModel = nonBlank.parse(modelVersion.trim());
  const result = new Map<string, CourseEditionEmbeddingRecord>();
  if (uniqueIds.length === 0) {
    return result;
  }

  const rows = await executor
    .select()
    .from(courseEditionEmbedding)
    .where(
      and(
        eq(courseEditionEmbedding.modelVersion, normalizedModel),
        inArray(courseEditionEmbedding.courseEditionId, uniqueIds),
      ),
    );
  for (const row of rows) {
    result.set(row.courseEditionId, row);
  }
  return result;
}
