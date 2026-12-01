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
