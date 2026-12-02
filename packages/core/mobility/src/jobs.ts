import { defineJob } from "@ea/jobs";
import { z } from "zod";
import { valueIndicatorsAcademicYearSchema } from "./value-indicators-options.ts";
import {
  MAX_VALUE_INDICATORS_GROUP_SIZE,
  MIN_VALUE_INDICATORS_GROUP_SIZE,
} from "./value-indicators-types.ts";

/**
 * Strict, identifier-only payload schema for `mobility.value_indicators_report`
 * (I2-13, D17). Allows only an optional `academicYear` (`AAAA-AA`) and an
 * optional `minGroupSize >= 5`. Rejects emails, free text and unknown keys.
 */
export const valueIndicatorsJobPayloadSchema = z
  .object({
    academicYear: valueIndicatorsAcademicYearSchema.nullable().default(null),
    minGroupSize: z
      .number()
      .int()
      .min(MIN_VALUE_INDICATORS_GROUP_SIZE)
      .max(MAX_VALUE_INDICATORS_GROUP_SIZE)
      .nullable()
      .default(null),
  })
  .strict();

export type ValueIndicatorsJobPayload = z.output<
  typeof valueIndicatorsJobPayloadSchema
>;

export type ValueIndicatorsJobPayloadInput = z.input<
  typeof valueIndicatorsJobPayloadSchema
>;

/** Builds and validates a canonical payload for `mobility.value_indicators_report`. */
export function buildValueIndicatorsJobPayload(
  input: ValueIndicatorsJobPayloadInput = {},
): ValueIndicatorsJobPayload {
  return valueIndicatorsJobPayloadSchema.parse(input);
}

/**
 * Idempotent background job that computes the k-anonymous university value
 * indicators report exclusively from existing `mobility` tables without adding
 * events to `@ea/audit` (I2-13, D17).
 */
export const mobilityValueIndicatorsReportJob = defineJob(
  "mobility.value_indicators_report",
  valueIndicatorsJobPayloadSchema,
  { retryLimit: 2, retryDelaySeconds: 10, retryDelayMaxSeconds: 120 },
);
