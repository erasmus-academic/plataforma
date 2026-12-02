import { z } from "zod";
import { mobilityPeriods } from "./schema.ts";

const uuid = z.uuid();

function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) =>
      value === undefined || (typeof value === "string" && !value.trim())
        ? null
        : value,
    schema.nullable(),
  );
}

const academicYear = z
  .string()
  .trim()
  .regex(/^[1-9]\d{3}-\d{2}$/)
  .refine(
    (year) => (Number(year.slice(0, 4)) + 1) % 100 === Number(year.slice(5)),
  );

export const contextIdSchema = uuid;

/**
 * Strict input schema for a student's academic context (I2-08).
 * `.strict()` rejects any unexpected property (e.g. `ownerUserId`, `userId`,
 * `transcript`, `grades` or uploaded files).
 */
export const studentContextInput = z
  .object({
    institutionId: uuid,
    degreeId: uuid,
    studyPlanId: optional(uuid),
    planCohortId: optional(uuid),
    academicYear: optional(academicYear),
    period: z.enum(mobilityPeriods),
    languages: z
      .array(z.string().trim().min(1).max(80))
      .max(20)
      .default([])
      .transform((items) => {
        const seen = new Set<string>();
        const unique: string[] = [];
        for (const item of items) {
          const key = item.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            unique.push(item);
          }
        }
        return unique;
      }),
    originCourseIds: z
      .array(uuid)
      .max(60)
      .default([])
      .transform((items) => [...new Set(items)]),
  })
  .strict();

export type StudentContextInput = z.input<typeof studentContextInput>;
export type ParsedStudentContextInput = z.output<typeof studentContextInput>;

export const interestIdSchema = uuid;

function patchOptionalNullable<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) =>
      value === undefined
        ? undefined
        : typeof value === "string" && !value.trim()
          ? null
          : value,
    schema.nullable().optional(),
  );
}

const destinationPriority = z.number().int().min(1).max(1000);
const destinationNotes = z.string().trim().min(1).max(1000);

/**
 * Strict input schema for adding a destination to the student's shortlist (I3-03).
 * `originInstitutionId` is never accepted from the client: it is always derived
 * from the student's stored academic context in PostgreSQL.
 * `.strict()` rejects unexpected fields (`files`, `grades`, `expediente`,
 * `ownerUserId`, `originInstitutionId`, etc.).
 */
export const destinationInterestAddInput = z
  .object({
    destinationInstitutionId: uuid,
    offerId: optional(uuid),
    priority: destinationPriority.nullable().default(null),
    notes: optional(destinationNotes),
  })
  .strict();

/**
 * Strict partial update schema for a destination interest entry (I3-03).
 * Only mutable columns (`offerId`, `priority`, `notes`) are accepted.
 */
export const destinationInterestUpdateInput = z
  .object({
    offerId: patchOptionalNullable(uuid),
    priority: destinationPriority.nullable().optional(),
    notes: patchOptionalNullable(destinationNotes),
  })
  .strict()
  .refine(
    (data) =>
      data.offerId !== undefined ||
      data.priority !== undefined ||
      data.notes !== undefined,
    { message: "At least one updatable field must be provided" },
  );

export type DestinationInterestAddInput = z.input<
  typeof destinationInterestAddInput
>;
export type ParsedDestinationInterestAddInput = z.output<
  typeof destinationInterestAddInput
>;
export type DestinationInterestUpdateInput = z.input<
  typeof destinationInterestUpdateInput
>;
export type ParsedDestinationInterestUpdateInput = z.output<
  typeof destinationInterestUpdateInput
>;
