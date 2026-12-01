import { z } from "zod";

// Amounts are decimal strings so JSON and JavaScript preserve every digit.
export const creditAmount = z
  .string()
  .regex(/^[0-9]{1,18}(?:\.[0-9]{1,18})?$/, { abort: true });
const positiveInteger = z.string().regex(/^[1-9][0-9]{0,17}$/, { abort: true });
const token = z.string().trim().min(1).max(80);
const tokens = z.array(token).min(1).max(100);

export const ratio = {
  numerator: positiveInteger,
  denominator: positiveInteger,
};
export const academicPeriod = z.enum(["S1", "S2", "anual"]);

const blockCredits = z
  .strictObject({
    system: token,
    tolerance: creditAmount,
    exception: z
      .strictObject({ condition: token, tolerance: creditAmount })
      .optional(),
  })
  .refine(
    ({ tolerance, exception }) =>
      !exception ||
      decimalUnits(exception.tolerance) >= decimalUnits(tolerance),
    { path: ["exception", "tolerance"] },
  );

export function decimalUnits(amount: string): bigint {
  const [whole, decimals = ""] = amount.split(".");
  return BigInt(whole + decimals.padEnd(18, "0"));
}

const minimumLoad = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("credits"),
    system: token,
    minimum: creditAmount,
  }),
  z
    .strictObject({ mode: z.literal("fraction"), ...ratio })
    .refine(
      ({ numerator, denominator }) => BigInt(numerator) <= BigInt(denominator),
      { path: ["numerator"] },
    ),
]);

export const ruleTypes = [
  "block_credits",
  "minimum_load",
  "period",
  "language",
  "course_category",
] as const;

export const ruleParameters = z.discriminatedUnion("type", [
  z.object({ type: z.literal("block_credits"), params: blockCredits }),
  z.object({ type: z.literal("minimum_load"), params: minimumLoad }),
  z.object({
    type: z.literal("period"),
    params: z.strictObject({
      compatible: z
        .partialRecord(academicPeriod, z.array(academicPeriod).min(1).max(3))
        .refine((mapping) => Object.keys(mapping).length > 0),
    }),
  }),
  z.object({
    type: z.literal("language"),
    params: z.strictObject({
      evidence: z.enum(["accredited", "declared_or_accredited"]),
      match: z.enum(["any", "all"]),
    }),
  }),
  z.object({
    type: z.literal("course_category"),
    params: z.strictObject({
      categories: tokens,
      condition: token.optional(),
    }),
  }),
]);

export type RuleType = (typeof ruleTypes)[number];
export type RuleParameters = z.infer<typeof ruleParameters>;
