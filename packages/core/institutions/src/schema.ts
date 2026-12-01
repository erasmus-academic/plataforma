import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  date,
  foreignKey,
  pgSchema,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const institutions = pgSchema("institutions");

function sourcedRecord() {
  return {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceUrl: text("source_url").notNull(),
    sourceQuote: text("source_quote").notNull(),
  };
}

function requiredSource(table: {
  sourceUrl: AnyPgColumn;
  sourceQuote: AnyPgColumn;
}) {
  return check(
    "source_required",
    sql`${table.sourceUrl} ~* '^https?://[^[:space:]]+$'
      AND ${table.sourceQuote} ~ '[^[:space:]]'`,
  );
}

function validity() {
  return {
    validFrom: date("valid_from").notNull(),
    validUntil: date("valid_until"),
  };
}

function orderedDates(table: {
  validFrom: AnyPgColumn;
  validUntil: AnyPgColumn;
}) {
  return check(
    "validity_order",
    sql`${table.validUntil} >= ${table.validFrom}`,
  );
}

export const institution = institutions.table(
  "institution",
  {
    ...sourcedRecord(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    country: text("country").notNull(),
    website: text("website").notNull(),
    erasmusCode: text("erasmus_code"),
  },
  (table) => [requiredSource(table)],
);

export const centre = institutions.table(
  "centre",
  {
    ...sourcedRecord(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institution.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
  },
  (table) => [
    requiredSource(table),
    unique().on(table.institutionId, table.id),
    unique().on(table.institutionId, table.name),
  ],
);

export const degree = institutions.table(
  "degree",
  {
    ...sourcedRecord(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institution.id, { onDelete: "restrict" }),
    centreId: uuid("centre_id"),
    name: text("name").notNull(),
    level: text("level").notNull(),
  },
  (table) => [
    requiredSource(table),
    foreignKey({
      columns: [table.institutionId, table.centreId],
      foreignColumns: [centre.institutionId, centre.id],
    }).onDelete("restrict"),
  ],
);

export const studyPlan = institutions.table(
  "study_plan",
  {
    ...sourcedRecord(),
    ...validity(),
    degreeId: uuid("degree_id")
      .notNull()
      .references(() => degree.id, { onDelete: "restrict" }),
    code: text("code").notNull(),
    previousId: uuid("previous_id").unique(),
  },
  (table) => [
    requiredSource(table),
    orderedDates(table),
    unique().on(table.degreeId, table.id),
    foreignKey({
      columns: [table.degreeId, table.previousId],
      foreignColumns: [table.degreeId, table.id],
    }).onDelete("restrict"),
  ],
);

export const planCohort = institutions.table(
  "plan_cohort",
  {
    ...sourcedRecord(),
    degreeId: uuid("degree_id").notNull(),
    studyPlanId: uuid("study_plan_id").notNull(),
    academicYear: text("academic_year").notNull(),
  },
  (table) => [
    requiredSource(table),
    unique().on(table.degreeId, table.academicYear),
    foreignKey({
      columns: [table.degreeId, table.studyPlanId],
      foreignColumns: [studyPlan.degreeId, studyPlan.id],
    }).onDelete("restrict"),
    check(
      "academic_year_format",
      sql`CASE
    WHEN ${table.academicYear} ~ '^[1-9][0-9]{3}-[0-9]{2}$'
    THEN (left(${table.academicYear}, 4)::integer + 1) % 100 = right(${table.academicYear}, 2)::integer
    ELSE false END`,
    ),
  ],
);

export const vocabularyTerm = institutions.table(
  "vocabulary_term",
  {
    ...sourcedRecord(),
    ...validity(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institution.id, { onDelete: "restrict" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    scope: text("scope").notNull(),
  },
  (table) => [
    requiredSource(table),
    orderedDates(table),
    unique().on(table.institutionId, table.key, table.scope, table.validFrom),
  ],
);
