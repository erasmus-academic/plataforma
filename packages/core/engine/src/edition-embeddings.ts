import { type AiPort, createAiPort, FakeAiAdapter } from "@ea/ai-port";
import {
  buildEditionEmbeddingText,
  CatalogError,
  type CourseEditionEmbeddingRecord,
  computeEditionEmbeddingContentHash,
  getPublishedEditionForEmbedding,
  listCourseEditionEmbeddings,
  storeCourseEditionEmbedding,
} from "@ea/catalog";
import { type Db, getDb } from "@ea/db";
import { DEFAULT_SIMILARITY_MODEL_VERSION } from "./analysis-types.ts";

export const DEFAULT_EMBEDDING_SCHEMA_VERSION = "i2-05a.v1" as const;

export type IndexEditionEmbeddingOptions = {
  aiPort?: AiPort;
  modelVersion?: string;
  schemaVersion?: string;
  actorUserId?: string | null;
  db?: Db;
};

export type IndexEditionEmbeddingResult =
  | {
      status: "reused" | "indexed";
      editionId: string;
      modelVersion: string;
      record: CourseEditionEmbeddingRecord;
      cacheHit: boolean;
    }
  | {
      status: "skipped";
      editionId: string;
      modelVersion: string;
      reason:
        | "ai_disabled"
        | "budget_exceeded"
        | "invalid_output"
        | "provider_error";
    };

/**
 * Computes and stores a versioned syllabus embedding for a published course
 * edition through `@ea/ai-port` (I2-05a, ADR-020).
 *
 * - Idempotent: if an embedding already exists for `(editionId, modelVersion)`,
 *   returns `{ status: "reused" }` with zero AI calls.
 * - Respects `AI_ENABLED=false` and monthly budget caps: returns
 *   `{ status: "skipped", reason }` without throwing when AI is unavailable.
 * - Never embeds PII (uses only published catalog title, contents and learning
 *   outcomes).
 */
export async function indexEditionEmbedding(
  editionId: string,
  options: IndexEditionEmbeddingOptions = {},
): Promise<IndexEditionEmbeddingResult> {
  const db = options.db ?? getDb();
  const modelVersion = (
    options.modelVersion ?? DEFAULT_SIMILARITY_MODEL_VERSION
  ).trim();
  const schemaVersion = (
    options.schemaVersion ?? DEFAULT_EMBEDDING_SCHEMA_VERSION
  ).trim();

  const edition = await getPublishedEditionForEmbedding(editionId, db);
  if (!edition) {
    throw new CatalogError("edition_missing");
  }

  const existingMap = await listCourseEditionEmbeddings(
    [edition.editionId],
    modelVersion,
    db,
  );
  const existing = existingMap.get(edition.editionId);
  if (existing) {
    return {
      status: "reused",
      editionId: edition.editionId,
      modelVersion,
      record: existing,
      cacheHit: true,
    };
  }

  const text = buildEditionEmbeddingText(edition);
  const contentHash = computeEditionEmbeddingContentHash(text);
  const aiPort =
    options.aiPort ??
    createAiPort({
      adapter: new FakeAiAdapter(),
      db,
    });

  const embedded = await aiPort.embedTexts({
    model: modelVersion,
    schemaVersion,
    texts: [text],
  });
  if (!embedded.ok) {
    return {
      status: "skipped",
      editionId: edition.editionId,
      modelVersion,
      reason: embedded.reason,
    };
  }

  const vector = embedded.data[0];
  if (!vector || vector.length === 0) {
    return {
      status: "skipped",
      editionId: edition.editionId,
      modelVersion,
      reason: "invalid_output",
    };
  }

  const stored = await storeCourseEditionEmbedding(
    {
      courseEditionId: edition.editionId,
      modelVersion,
      contentHash,
      embedding: vector,
      actorUserId: options.actorUserId ?? null,
    },
    db,
  );

  return {
    status: stored.created ? "indexed" : "reused",
    editionId: edition.editionId,
    modelVersion,
    record: stored.record,
    cacheHit: embedded.cacheHit || !stored.created,
  };
}

/**
 * Loads pre-computed embeddings from PostgreSQL for a set of course editions
 * and one similarity model version. Makes zero external or AI calls so base
 * layer retrieval works even when AI is turned off (I2-05a, ADR-020).
 */
export async function loadStoredVectorsForEditions(
  editionIds: readonly string[],
  modelVersion: string = DEFAULT_SIMILARITY_MODEL_VERSION,
  db: Db = getDb(),
): Promise<Map<string, readonly number[]>> {
  const records = await listCourseEditionEmbeddings(
    editionIds,
    modelVersion,
    db,
  );
  const vectors = new Map<string, readonly number[]>();
  for (const [editionId, record] of records) {
    vectors.set(editionId, record.embedding);
  }
  return vectors;
}
