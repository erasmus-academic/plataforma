import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  ExtractedFields,
  FragmentField,
  FragmentLocator,
  PiiRemovalBreakdown,
  PrivateCourseCard,
  QualityReport,
} from "./extraction/types.ts";

// Private to this module: never export from index.ts.
export const sourcesSchema = pgSchema("sources");

const tz = (name: string) => timestamp(name, { withTimezone: true });

export const sourceKind = sourcesSchema.enum("source_kind", [
  "html",
  "pdf",
  "index",
  "sitemap",
]);

export const sourceStatus = sourcesSchema.enum("source_status", [
  "active",
  "paused",
  "blocked",
  "retired",
]);

export const robotsStatus = sourcesSchema.enum("robots_status", [
  "allowed",
  "disallowed",
  "missing",
  "error",
  "unknown",
]);

export const tdmReservation = sourcesSchema.enum("tdm_reservation", [
  "none",
  "reserved",
  "unknown",
]);

// Capture rows are strictly append-only (ARQUITECTURA §12.4/§13):
// `capture.status` records the immutable capture-time outcome, while review
// states (`in_review`, `published`, `rejected`) live in `capture_review`.
export const captureStatus = sourcesSchema.enum("capture_status", [
  "discovered",
  "downloaded",
  "unavailable",
  "reserved",
]);

export const captureReviewDecision = sourcesSchema.enum(
  "capture_review_decision",
  ["in_review", "published", "rejected"],
);

export const fetchOutcome = sourcesSchema.enum("fetch_outcome", [
  "downloaded",
  "not_modified",
  "unchanged",
  "reserved",
  "robots_disallowed",
  "unavailable",
  "retryable_error",
  "failed",
]);

export const source = sourcesSchema.table(
  "source",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Owning institution id (no cross-schema FK per ADR-014).
    institutionId: uuid("institution_id").notNull(),
    url: text("url").notNull().unique(),
    kind: sourceKind("kind").notNull(),
    connector: text("connector").notNull(),
    status: sourceStatus("status").default("active").notNull(),
    minIntervalSeconds: integer("min_interval_seconds").default(5).notNull(),
    robotsStatus: robotsStatus("robots_status").default("unknown").notNull(),
    robotsCheckedAt: tz("robots_checked_at"),
    robotsRules: text("robots_rules"),
    legalNoticeUrl: text("legal_notice_url"),
    legalNoticeSummary: text("legal_notice_summary"),
    tdmReservation: tdmReservation("tdm_reservation")
      .default("unknown")
      .notNull(),
    createdAt: tz("created_at").defaultNow().notNull(),
    updatedAt: tz("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("source_institution_id_idx").on(table.institutionId),
    check("source_min_interval_positive", sql`${table.minIntervalSeconds} > 0`),
  ],
);

export const capture = sourcesSchema.table(
  "capture",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => source.id, { onDelete: "restrict" }),
    sourceUrl: text("source_url").notNull(),
    status: captureStatus("status").notNull(),
    capturedAt: tz("captured_at").defaultNow().notNull(),
    httpStatus: integer("http_status"),
    contentType: text("content_type"),
    fileSha256: text("file_sha256"),
    fileSizeBytes: integer("file_size_bytes"),
    // Content-addressed key under captures/<sha256> in @ea/files.
    fileKey: text("file_key"),
    // Normalized text fingerprint (AR-13); falls back to fileSha256 when text
    // cannot be extracted or no custom normalizer is provided.
    normalizedTextSha256: text("normalized_text_sha256"),
    normalizerVersion: text("normalizer_version"),
    etag: text("etag"),
    lastModified: text("last_modified"),
    createdAt: tz("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("capture_file_key_idx").on(table.fileKey),
    index("capture_source_captured_at_idx").on(
      table.sourceId,
      table.capturedAt,
    ),
    index("capture_source_url_text_hash_idx").on(
      table.sourceId,
      table.sourceUrl,
      table.normalizedTextSha256,
    ),
    check(
      "capture_non_content_has_no_file",
      sql`${table.status} = 'downloaded' OR (${table.fileKey} IS NULL AND ${table.fileSha256} IS NULL AND ${table.fileSizeBytes} IS NULL)`,
    ),
    check(
      "capture_file_key_space_prefix",
      sql`${table.fileKey} IS NULL OR ${table.fileKey} LIKE 'captures/%'`,
    ),
    check(
      "capture_file_size_non_negative",
      sql`${table.fileSizeBytes} IS NULL OR ${table.fileSizeBytes} >= 0`,
    ),
  ],
);

export const capturePurge = sourcesSchema.table("capture_purge", {
  captureId: uuid("capture_id")
    .primaryKey()
    .references(() => capture.id, { onDelete: "restrict" }),
  purgedAt: tz("purged_at").defaultNow().notNull(),
  reason: text("reason").notNull(),
});

export const captureReview = sourcesSchema.table(
  "capture_review",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => capture.id, { onDelete: "restrict" }),
    decision: captureReviewDecision("decision").notNull(),
    // Better Auth user id (text, no cross-schema FK per ADR-014).
    decidedBy: text("decided_by"),
    notes: text("notes"),
    decidedAt: tz("decided_at").defaultNow().notNull(),
  },
  (table) => [
    index("capture_review_capture_decided_at_idx").on(
      table.captureId,
      table.decidedAt,
    ),
  ],
);

export const fetchAttempt = sourcesSchema.table(
  "fetch_attempt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => source.id, { onDelete: "restrict" }),
    targetUrl: text("target_url").notNull(),
    host: text("host").notNull(),
    outcome: fetchOutcome("outcome").notNull(),
    httpStatus: integer("http_status"),
    attemptNumber: integer("attempt_number").default(1).notNull(),
    captureId: uuid("capture_id").references(() => capture.id, {
      onDelete: "restrict",
    }),
    errorCode: text("error_code"),
    durationMs: integer("duration_ms").notNull(),
    attemptedAt: tz("attempted_at").defaultNow().notNull(),
  },
  (table) => [
    index("fetch_attempt_host_attempted_at_idx").on(
      table.host,
      table.attemptedAt,
    ),
    index("fetch_attempt_source_attempted_at_idx").on(
      table.sourceId,
      table.attemptedAt,
    ),
    check("fetch_attempt_number_positive", sql`${table.attemptNumber} >= 1`),
    check("fetch_attempt_duration_non_negative", sql`${table.durationMs} >= 0`),
  ],
);

// Immutable, append-only extraction records (ARQUITECTURA §12.4/§13, I1-06).
export const extraction = sourcesSchema.table(
  "extraction",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => capture.id, { onDelete: "restrict" }),
    extractorVersion: text("extractor_version").notNull(),
    profileId: text("profile_id").notNull(),
    extractedFields: jsonb("extracted_fields")
      .$type<ExtractedFields>()
      .notNull(),
    qualityReport: jsonb("quality_report").$type<QualityReport>().notNull(),
    piiRemovedCount: integer("pii_removed_count").notNull(),
    piiBreakdown: jsonb("pii_breakdown").$type<PiiRemovalBreakdown>().notNull(),
    extractedAt: tz("extracted_at").defaultNow().notNull(),
  },
  (table) => [
    index("extraction_capture_extracted_at_idx").on(
      table.captureId,
      table.extractedAt,
    ),
    check(
      "extraction_pii_removed_non_negative",
      sql`${table.piiRemovedCount} >= 0`,
    ),
  ],
);

// Read-only course cards never have extraction or fragment identities of their own.
export const privateCourseCard = sourcesSchema.table(
  "private_course_card",
  {
    extractionId: uuid("extraction_id")
      .notNull()
      .references(() => extraction.id, { onDelete: "restrict" }),
    code: text("code").notNull(),
    title: text("title"),
    quotes: jsonb("quotes").$type<PrivateCourseCard["quotes"]>().notNull(),
    quality: jsonb("quality").$type<QualityReport>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.extractionId, table.code] })],
);

// Immutable, append-only citable fragments — strictly PII-free (I1-06).
export const fragment = sourcesSchema.table(
  "fragment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    extractionId: uuid("extraction_id")
      .notNull()
      .references(() => extraction.id, { onDelete: "restrict" }),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => capture.id, { onDelete: "restrict" }),
    field: text("field").$type<FragmentField>().notNull(),
    orderIndex: integer("order_index").notNull(),
    text: text("text").notNull(),
    locator: jsonb("locator").$type<FragmentLocator>().notNull(),
    createdAt: tz("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("fragment_extraction_order_idx").on(
      table.extractionId,
      table.orderIndex,
    ),
    index("fragment_capture_idx").on(table.captureId),
    check("fragment_order_index_non_negative", sql`${table.orderIndex} >= 0`),
    check("fragment_text_non_empty", sql`length(btrim(${table.text})) > 0`),
  ],
);
