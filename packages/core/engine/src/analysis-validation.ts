import { z } from "zod";
import {
  analysisBlockStatuses,
  DEFAULT_ANALYSIS_TOP_K,
} from "./analysis-types.ts";

const uuid = z.uuid().transform((value) => value.toLowerCase());

const isoDate = z.iso.date();

const academicYearSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{3}-\d{2}$/, "academicYear must use AAAA-AA format")
  .refine(
    (year) => (Number(year.slice(0, 4)) + 1) % 100 === Number(year.slice(5)),
    "academicYear must use consecutive years",
  );

const positiveExactDecimal = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/)
  .refine((value) => !/^0(?:\.0+)?$/.test(value), {
    message: "Credit amount must be strictly positive",
  });

const httpUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine((value) => {
    if (/\s/.test(value)) return false;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  });

const positiveIntegerString = z.string().regex(/^[1-9][0-9]{0,17}$/);

const creditAmountSchema = z
  .object({
    amount: positiveExactDecimal,
    system: z.string().trim().min(1).max(80),
  })
  .strict();

const creditConversionSchema = z
  .object({
    fromSystem: z.string().trim().min(1).max(80),
    toSystem: z.string().trim().min(1).max(80),
    numerator: positiveIntegerString,
    denominator: positiveIntegerString,
    sourceUrl: httpUrlSchema,
    sourceQuote: z.string().trim().min(1).max(1000),
  })
  .strict();

export const analysisIdSchema = uuid;

/**
 * Strict input schema for requesting a destination analysis (I2-06a).
 * Rejects unexpected keys (uploaded files, transcripts, grades, etc.).
 */
export const requestAnalysisInputSchema = z
  .object({
    destinationInstitutionId: uuid,
    contextId: uuid.optional(),
    ownerUserId: z.string().trim().min(1).max(100).optional(),
    academicYear: academicYearSchema.optional(),
    asOf: isoDate.optional(),
    topK: z.number().int().min(1).max(50).default(DEFAULT_ANALYSIS_TOP_K),
    referenceLoad: creditAmountSchema.optional(),
    conditions: z
      .record(z.string().trim().min(1).max(80), z.boolean().nullable())
      .optional(),
    creditConversions: z.array(creditConversionSchema).max(20).optional(),
  })
  .strict();

export type ParsedRequestAnalysisInput = z.output<
  typeof requestAnalysisInputSchema
>;

/**
 * Closed Zod schema for structured LLM analysis responses via `@ea/ai-port`.
 * Every claim MUST supply a UUID `fragmentId`, a verbatim `quotedText`, and a
 * non-empty `rationale` (verified literally afterwards against stored fragments).
 */
export const llmAnalysisClaimSchema = z
  .object({
    fragmentId: uuid,
    quotedText: z.string().min(1).max(2000),
    rationale: z.string().trim().min(1).max(1000),
  })
  .strict();

export const llmAnalysisDoubtSchema = z
  .object({
    code: z.string().trim().min(1).max(80),
    message: z.string().trim().min(1).max(1000),
    sourceUrl: httpUrlSchema.nullable().optional(),
  })
  .strict();

export const llmAnalysisBlockSchema = z
  .object({
    originCourseEditionIds: z.array(uuid).min(1).max(20),
    destinationCourseEditionIds: z.array(uuid).min(1).max(20),
    proposedStatus: z.enum(analysisBlockStatuses),
    claims: z.array(llmAnalysisClaimSchema).max(30).default([]),
    doubts: z.array(llmAnalysisDoubtSchema).max(20).optional(),
  })
  .strict();

export const llmAnalysisOutputSchema = z
  .object({
    blocks: z.array(llmAnalysisBlockSchema).max(50),
    doubts: z.array(llmAnalysisDoubtSchema).max(50).default([]),
  })
  .strict();

export type LlmAnalysisOutput = z.infer<typeof llmAnalysisOutputSchema>;
