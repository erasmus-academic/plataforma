import { z } from "zod";
import {
  InvalidValueIndicatorsOptionsError,
  MAX_VALUE_INDICATORS_GROUP_SIZE,
  MIN_VALUE_INDICATORS_GROUP_SIZE,
  type ResolvedValueIndicatorsOptions,
  type ValueIndicatorsReportOptions,
} from "./value-indicators-types.ts";

/** Strict academic year validator (`AAAA-AA` with consecutive years, e.g. `2026-27`). */
export const valueIndicatorsAcademicYearSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{3}-\d{2}$/)
  .refine(
    (year) => (Number(year.slice(0, 4)) + 1) % 100 === Number(year.slice(5)),
  );

/**
 * Validates and resolves report options while enforcing the hard k-anonymity
 * floor (`minGroupSize >= 5`). Error messages are static and never echo raw
 * input values.
 */
export function resolveValueIndicatorsOptions(
  options: ValueIndicatorsReportOptions = {},
): ResolvedValueIndicatorsOptions {
  let academicYear: string | null = null;
  if (options.academicYear !== undefined && options.academicYear !== null) {
    const parsedYear = valueIndicatorsAcademicYearSchema.safeParse(
      options.academicYear,
    );
    if (!parsedYear.success) {
      throw new InvalidValueIndicatorsOptionsError(
        "academicYear must match AAAA-AA with consecutive years",
      );
    }
    academicYear = parsedYear.data;
  }

  let minGroupSize: number = MIN_VALUE_INDICATORS_GROUP_SIZE;
  if (options.minGroupSize !== undefined && options.minGroupSize !== null) {
    if (
      typeof options.minGroupSize !== "number" ||
      !Number.isInteger(options.minGroupSize) ||
      options.minGroupSize < MIN_VALUE_INDICATORS_GROUP_SIZE ||
      options.minGroupSize > MAX_VALUE_INDICATORS_GROUP_SIZE
    ) {
      throw new InvalidValueIndicatorsOptionsError(
        `minGroupSize must be an integer between ${MIN_VALUE_INDICATORS_GROUP_SIZE} and ${MAX_VALUE_INDICATORS_GROUP_SIZE}`,
      );
    }
    minGroupSize = options.minGroupSize;
  }

  const generatedAt = options.generatedAt ?? new Date();
  if (
    !(generatedAt instanceof Date) ||
    Number.isNaN(generatedAt.getTime())
  ) {
    throw new InvalidValueIndicatorsOptionsError(
      "generatedAt must be a valid Date",
    );
  }

  return { academicYear, minGroupSize, generatedAt };
}
