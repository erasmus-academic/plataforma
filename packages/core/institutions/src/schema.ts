import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { type RuleParameters, ruleTypes } from "./rule-parameters.ts";
import { ruleSourceUrlPattern } from "./rule-source.ts";

export type CallDeadline = {
  key: string;
  label: string;
  startsAt: string | null;
  endsAt: string | null;
  sourceUrl: string;
  sourceQuote: string;
};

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
    unique().on(table.institutionId, table.id),
    unique().on(table.institutionId, table.id, table.centreId),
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

export const rule = institutions.table(
  "rule",
  {
    ...sourcedRecord(),
    ...validity(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institution.id, { onDelete: "restrict" }),
    centreId: uuid("centre_id"),
    degreeId: uuid("degree_id"),
    studyPlanId: uuid("study_plan_id"),
    previousId: uuid("previous_id")
      .unique()
      .references((): AnyPgColumn => rule.id, { onDelete: "restrict" }),
    type: text("type", { enum: ruleTypes }).notNull(),
    params: jsonb("params").$type<RuleParameters["params"]>().notNull(),
    status: text("status", { enum: ["draft", "published"] }).notNull(),
  },
  (table) => [
    requiredSource(table),
    orderedDates(table),
    check(
      "rule_source_url",
      sql`${table.sourceUrl} ~ ${sql.raw(`'${ruleSourceUrlPattern}'`)}
        AND char_length(${table.sourceUrl}) <= 2048`,
    ),
    check(
      "rule_source_quote",
      sql`${table.sourceQuote} ~ '[^[:space:]   -   　﻿]'
        AND char_length(${table.sourceQuote}) <= 4000`,
    ),
    check(
      "rule_plan_requires_degree",
      sql`${table.studyPlanId} IS NULL OR ${table.degreeId} IS NOT NULL`,
    ),
    check("rule_status", sql`${table.status} IN ('draft', 'published')`),
    check(
      "rule_type",
      sql`${table.type} IN (${sql.join(
        ruleTypes.map((type) => sql.raw(`'${type}'`)),
        sql`, `,
      )})`,
    ),
    check("rule_params_object", sql`jsonb_typeof(${table.params}) = 'object'`),
    foreignKey({
      columns: [table.institutionId, table.centreId],
      foreignColumns: [centre.institutionId, centre.id],
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.institutionId, table.degreeId],
      foreignColumns: [degree.institutionId, degree.id],
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.institutionId, table.degreeId, table.centreId],
      foreignColumns: [degree.institutionId, degree.id, degree.centreId],
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.degreeId, table.studyPlanId],
      foreignColumns: [studyPlan.degreeId, studyPlan.id],
    }).onDelete("restrict"),
  ],
);

function academicYearFormat(column: AnyPgColumn) {
  return check(
    "academic_year_format",
    sql`CASE
    WHEN ${column} ~ '^[1-9][0-9]{3}-[0-9]{2}$'
    THEN (left(${column}, 4)::integer + 1) % 100 = right(${column}, 2)::integer
    ELSE false END`,
  );
}

export const programme = institutions.table(
  "programme",
  {
    ...sourcedRecord(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
  },
  (table) => [
    requiredSource(table),
    check("programme_code_non_empty", sql`btrim(${table.code}) <> ''`),
    check("programme_name_non_empty", sql`btrim(${table.name}) <> ''`),
  ],
);

export const call = institutions.table(
  "call",
  {
    ...sourcedRecord(),
    programmeId: uuid("programme_id")
      .notNull()
      .references(() => programme.id, { onDelete: "restrict" }),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institution.id, { onDelete: "restrict" }),
    academicYear: text("academic_year").notNull(),
    title: text("title").notNull(),
    applicationOpensAt: date("application_opens_at"),
    applicationClosesAt: date("application_closes_at"),
    deadlines: jsonb("deadlines")
      .$type<CallDeadline[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
  },
  (table) => [
    requiredSource(table),
    academicYearFormat(table.academicYear),
    check("call_title_non_empty", sql`btrim(${table.title}) <> ''`),
    check(
      "call_application_window_order",
      sql`${table.applicationOpensAt} IS NULL
        OR ${table.applicationClosesAt} IS NULL
        OR ${table.applicationClosesAt} >= ${table.applicationOpensAt}`,
    ),
    check(
      "call_deadlines_array",
      sql`jsonb_typeof(${table.deadlines}) = 'array'`,
    ),
    unique().on(table.programmeId, table.institutionId, table.academicYear),
    unique().on(table.institutionId, table.programmeId, table.id),
  ],
);

export const agreement = institutions.table(
  "agreement",
  {
    ...sourcedRecord(),
    ...validity(),
    programmeId: uuid("programme_id")
      .notNull()
      .references(() => programme.id, { onDelete: "restrict" }),
    originInstitutionId: uuid("origin_institution_id")
      .notNull()
      .references(() => institution.id, { onDelete: "restrict" }),
    originCentreId: uuid("origin_centre_id"),
    destinationInstitutionId: uuid("destination_institution_id")
      .notNull()
      .references(() => institution.id, { onDelete: "restrict" }),
    destinationCentreId: uuid("destination_centre_id"),
    code: text("code"),
    iscedCode: text("isced_code"),
  },
  (table) => [
    requiredSource(table),
    orderedDates(table),
    check(
      "agreement_distinct_institutions",
      sql`${table.originInstitutionId} <> ${table.destinationInstitutionId}`,
    ),
    unique().on(table.originInstitutionId, table.programmeId, table.id),
    foreignKey({
      columns: [table.originInstitutionId, table.originCentreId],
      foreignColumns: [centre.institutionId, centre.id],
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.destinationInstitutionId, table.destinationCentreId],
      foreignColumns: [centre.institutionId, centre.id],
    }).onDelete("restrict"),
  ],
);

export const offer = institutions.table(
  "offer",
  {
    ...sourcedRecord(),
    originInstitutionId: uuid("origin_institution_id").notNull(),
    programmeId: uuid("programme_id").notNull(),
    callId: uuid("call_id").notNull(),
    agreementId: uuid("agreement_id").notNull(),
    degreeId: uuid("degree_id").notNull(),
    places: integer("places").notNull(),
    months: numeric("months", { precision: 5, scale: 2 }),
    level: text("level"),
    languages: text("languages").array().notNull().default(sql`'{}'::text[]`),
    languageRequirement: text("language_requirement"),
    notes: text("notes"),
  },
  (table) => [
    requiredSource(table),
    check("offer_places_positive", sql`${table.places} > 0`),
    check(
      "offer_months_positive",
      sql`${table.months} IS NULL OR ${table.months} > 0`,
    ),
    foreignKey({
      columns: [table.originInstitutionId, table.programmeId, table.callId],
      foreignColumns: [call.institutionId, call.programmeId, call.id],
    }).onDelete("restrict"),
    foreignKey({
      columns: [
        table.originInstitutionId,
        table.programmeId,
        table.agreementId,
      ],
      foreignColumns: [
        agreement.originInstitutionId,
        agreement.programmeId,
        agreement.id,
      ],
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.originInstitutionId, table.degreeId],
      foreignColumns: [degree.institutionId, degree.id],
    }).onDelete("restrict"),
    index("offer_call_degree_idx").on(table.callId, table.degreeId),
    index("offer_agreement_idx").on(table.agreementId),
  ],
);
