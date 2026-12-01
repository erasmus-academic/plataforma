import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgSchema,
  text,
  timestamp,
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
