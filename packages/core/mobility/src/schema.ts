import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// Private to this module: never export from index.ts.
export const mobility = pgSchema("mobility");

export const mobilityPeriods = ["S1", "S2", "anual", "desconocido"] as const;
export type MobilityPeriod = (typeof mobilityPeriods)[number];

/**
 * Private academic context selected by a student (I2-08).
 * Stores only selections (institution, degree, study plan/cohort, period,
 * languages and origin course identifiers); never transcripts, grades or files.
 * No cross-schema foreign keys (ADR-014).
 */
export const studentContext = mobility.table(
  "student_context",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull().unique(),
    institutionId: uuid("institution_id").notNull(),
    degreeId: uuid("degree_id").notNull(),
    studyPlanId: uuid("study_plan_id"),
    planCohortId: uuid("plan_cohort_id"),
    academicYear: text("academic_year"),
    period: text("period", { enum: mobilityPeriods }).notNull(),
    languages: text("languages").array().notNull().default(sql`'{}'::text[]`),
    originCourseIds: uuid("origin_course_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "student_context_period",
      sql`${table.period} IN ('S1', 'S2', 'anual', 'desconocido')`,
    ),
    check(
      "student_context_academic_year",
      sql`${table.academicYear} IS NULL OR (
        CASE
          WHEN ${table.academicYear} ~ '^[1-9][0-9]{3}-[0-9]{2}$'
          THEN (left(${table.academicYear}, 4)::integer + 1) % 100 = right(${table.academicYear}, 2)::integer
          ELSE false
        END
      )`,
    ),
    index("student_context_institution_idx").on(table.institutionId),
  ],
);

/**
 * Private list of destinations a student is considering (I3-03).
 * One entry per student and destination institution — never creates a separate
 * case/dossier per destination (DOMINIO lesson 5).
 * No cross-schema foreign keys (ADR-014).
 */
export const destinationInterest = mobility.table(
  "destination_interest",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull(),
    originInstitutionId: uuid("origin_institution_id").notNull(),
    destinationInstitutionId: uuid("destination_institution_id").notNull(),
    offerId: uuid("offer_id"),
    priority: integer("priority"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("destination_interest_user_destination_unique").on(
      table.userId,
      table.destinationInstitutionId,
    ),
    check(
      "destination_interest_distinct_institutions",
      sql`${table.originInstitutionId} <> ${table.destinationInstitutionId}`,
    ),
    check(
      "destination_interest_priority_positive",
      sql`${table.priority} IS NULL OR ${table.priority} > 0`,
    ),
    index("destination_interest_user_idx").on(table.userId),
    index("destination_interest_origin_institution_idx").on(
      table.originInstitutionId,
    ),
  ],
);
