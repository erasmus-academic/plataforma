import { jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

// Private to this module: never export it from index.ts.
export const auditSchema = pgSchema("audit");

export const auditEvent = auditSchema.table("event", {
  id: uuid("id").primaryKey().defaultRandom(),
  occurredAt: timestamp("occurred_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  // Deliberately not a foreign key: the trail must outlive the user row.
  actorUserId: text("actor_user_id"),
  action: text("action").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
});
