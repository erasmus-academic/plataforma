import { createHash, randomUUID } from "node:crypto";
import { createAiPort, FakeAiAdapter } from "@ea/ai-port";
import {
  buildEditionEmbeddingText,
  CatalogError,
  computeEditionEmbeddingContentHash,
  createCourseDraft,
  type FieldFragmentRefs,
  listCourseEditionEmbeddings,
  publishCourseEdition,
  resolveCourse,
  storeCourseEditionEmbedding,
} from "@ea/catalog";
import { closeDb } from "@ea/db";
import {
  indexEditionEmbedding,
  loadStoredVectorsForEditions,
} from "@ea/engine";
import { type EntryKind, saveEntry } from "@ea/institutions";
import {
  type ConnectorExtractionProfile,
  extractCapture,
  recordCaptureReview,
  registerSource,
} from "@ea/sources";
import { afterAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

const actor = "synthetic-embedding-reviewer";
const quote = {
  sourceUrl: "https://example.test/guides",
  sourceQuote: "Synthetic academic source.",
};
const profile: ConnectorExtractionProfile = {
  profileId: "synthetic-embedding-guide",
  version: "1",
  format: "html",
  fields: {
    code: [{ labelPattern: /^Code$/ }],
    title: [{ selector: "h1" }],
    credits: [{ labelPattern: /^Credits$/ }],
    period: [{ labelPattern: /^Period$/ }],
    languages: [{ labelPattern: /^Language$/ }],
    contents: [{ selector: "#contents" }],
    learningOutcomes: [{ selector: "#outcomes" }],
  },
};

async function save(kind: EntryKind, values: object) {
  const result = await saveEntry(kind, null, { ...values, ...quote }, actor);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

async function createEditionFixture({
  code,
  title,
  contents,
  outcomes,
  publish = true,
  onEditionPublished,
}: {
  code: string;
  title: string;
  contents: string;
  outcomes: string;
  publish?: boolean;
  onEditionPublished?: (event: {
    editionId: string;
    courseId: string;
    actorUserId: string;
  }) => Promise<void>;
}) {
  const institutionId = await save("institution", {
    code: randomUUID(),
    name: `Synthetic University ${code}`,
    country: "Spain",
    website: quote.sourceUrl,
  });
  const course = await resolveCourse({ institutionId, code, title }, actor);
  const source = await registerSource({
    institutionId,
    url: `https://example.test/guides/${course.id}`,
    kind: "html",
    connector: profile.profileId,
  });
  const bytes = Buffer.from(
    `<h1>${title}</h1><p>Code: ${code}</p><p>Credits: 6 ECTS</p>
     <p>Period: First term</p><p>Language: Spanish</p>
     <p id="contents">${contents}</p><p id="outcomes">${outcomes}</p>`,
  );
  const captureId = randomUUID();
  await sql().query(
    `INSERT INTO sources.capture (id, source_id, source_url, status, content_type, file_key, captured_at)
     VALUES ($1, $2, $3, 'downloaded', 'text/html', $4, $5)`,
    // A valid content key: the retention purge parses it.
    [
      captureId,
      source.id,
      source.url,
      `captures/${createHash("sha256").update(captureId).digest("hex")}`,
      new Date(),
    ],
  );
  const extracted = await extractCapture({
    captureId,
    profile,
    files: {
      get: async () => bytes,
      put: async () => {
        throw new Error("Unexpected file write");
      },
      exists: async () => true,
    },
  });
  await recordCaptureReview({
    captureId,
    decision: "published",
    decidedBy: actor,
    notes: "Synthetic review for I2-05a embedding test.",
  });
  const refs: FieldFragmentRefs = {};
  for (const fragment of extracted.fragments) {
    if (fragment.field === "section") continue;
    const field = fragment.field as keyof FieldFragmentRefs;
    const list = refs[field] ?? [];
    list.push(fragment.id);
    refs[field] = list;
  }
  const draft = await createCourseDraft(
    {
      courseId: course.id,
      academicYear: "2026-27",
      extractionId: extracted.extraction.id,
      fieldFragmentRefs: refs,
      periodNormalized: "S1",
    },
    actor,
  );
  if (!publish) {
    return { edition: draft, course };
  }
  const published = await publishCourseEdition(
    draft.id,
    actor,
    undefined,
    onEditionPublished
      ? {
          onEditionPublished: async (event) => {
            await onEditionPublished(event);
          },
        }
      : undefined,
  );
  return { edition: published.edition, course };
}

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("course edition versioned embeddings (I2-05a)", () => {
  it("invokes onEditionPublished hook, rejects unpublished drafts, and stores immutable versioned embeddings", async () => {
    const publishedEvents: string[] = [];
    const draftFixture = await createEditionFixture({
      code: "EMB-DRAFT-01",
      title: "Draft course",
      contents: "Unpublished syllabus.",
      outcomes: "Unpublished outcomes.",
      publish: false,
    });
    const hash = computeEditionEmbeddingContentHash("Draft course");
    await expect(
      storeCourseEditionEmbedding({
        courseEditionId: draftFixture.edition.id,
        modelVersion: "test-embed-v1",
        contentHash: hash,
        embedding: [3, 4],
      }),
    ).rejects.toMatchObject({
      name: "CatalogError",
      reason: "edition_not_published",
    });

    const fixture = await createEditionFixture({
      code: "EMB-PUB-01",
      title: "Sistemas Operativos",
      contents: "Planificación de procesos, memoria virtual y concurrencia.",
      outcomes: "Diseñar subsistemas del núcleo.",
      publish: true,
      onEditionPublished: async (event) => {
        publishedEvents.push(event.editionId);
      },
    });
    expect(publishedEvents).toEqual([fixture.edition.id]);

    const adapter = new FakeAiAdapter({ embeddingDimensions: 8 });
    const enabledPort = createAiPort({
      adapter,
      config: {
        aiEnabled: true,
        monthlyBudgetMicroEur: 1_000_000,
        budgetWarningRatio: 0.8,
      },
    });

    const first = await indexEditionEmbedding(fixture.edition.id, {
      aiPort: enabledPort,
      modelVersion: "fake-embed-v1",
      actorUserId: actor,
    });
    expect(first.status).toBe("indexed");
    if (first.status === "skipped") throw new Error("Expected indexed");
    expect(first.record.dimensions).toBe(8);
    expect(adapter.embedCalls).toHaveLength(1);

    // Second invocation for the same (edition, modelVersion) reuses stored row with 0 AI calls.
    const second = await indexEditionEmbedding(fixture.edition.id, {
      aiPort: enabledPort,
      modelVersion: "fake-embed-v1",
    });
    expect(second.status).toBe("reused");
    expect(adapter.embedCalls).toHaveLength(1);

    // Different model version stores a separate row without mutating v1.
    const v2 = await indexEditionEmbedding(fixture.edition.id, {
      aiPort: enabledPort,
      modelVersion: "fake-embed-v2",
    });
    expect(v2.status).toBe("indexed");
    expect(adapter.embedCalls).toHaveLength(2);

    // Audit event recorded without PII or raw vector components.
    const auditRows = await sql().query(
      `SELECT metadata FROM audit.event
       WHERE action = 'catalog.edition_embedding_stored' AND subject_id = $1`,
      [fixture.edition.id],
    );
    expect(auditRows.rowCount).toBe(2);
    for (const row of auditRows.rows) {
      expect(row.metadata).not.toHaveProperty("embedding");
      expect(row.metadata).toHaveProperty("dimensions", 8);
    }

    // Database trigger enforces append-only immutability even for admin owner.
    await expect(
      sql().query(
        "UPDATE catalog.course_edition_embedding SET dimensions = 16 WHERE course_edition_id = $1",
        [fixture.edition.id],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      sql().query(
        "DELETE FROM catalog.course_edition_embedding WHERE course_edition_id = $1",
        [fixture.edition.id],
      ),
    ).rejects.toMatchObject({ code: "42501" });

    // Stored vectors can be loaded offline when AI is disabled.
    const disabledPort = createAiPort({
      adapter: new FakeAiAdapter(),
      config: {
        aiEnabled: false,
        monthlyBudgetMicroEur: 0,
        budgetWarningRatio: 0.8,
      },
    });
    const skipped = await indexEditionEmbedding(fixture.edition.id, {
      aiPort: disabledPort,
      modelVersion: "fake-embed-v3-disabled",
    });
    expect(skipped).toEqual({
      status: "skipped",
      editionId: fixture.edition.id,
      modelVersion: "fake-embed-v3-disabled",
      reason: "ai_disabled",
    });

    const loaded = await loadStoredVectorsForEditions(
      [fixture.edition.id],
      "fake-embed-v1",
    );
    expect(loaded.get(fixture.edition.id)).toHaveLength(8);

    const listed = await listCourseEditionEmbeddings(
      [fixture.edition.id],
      "fake-embed-v2",
    );
    expect(listed.get(fixture.edition.id)?.contentHash).toBe(
      computeEditionEmbeddingContentHash(
        buildEditionEmbeddingText({
          title: fixture.course.title,
          contents: fixture.edition.contents,
          learningOutcomes: fixture.edition.learningOutcomes,
        }),
      ),
    );

    // Mismatched contentHash for an existing (edition, modelVersion) raises CatalogError.
    await expect(
      storeCourseEditionEmbedding({
        courseEditionId: fixture.edition.id,
        modelVersion: "fake-embed-v1",
        contentHash: "0".repeat(64),
        embedding: [1, 0, 0, 0, 0, 0, 0, 0],
      }),
    ).rejects.toBeInstanceOf(CatalogError);
  });
});
