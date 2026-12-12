import { scanForPii } from "@ea/ai-port";
import { z } from "zod";
import { isThematicWording } from "./analysis-rule-wording.ts";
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

const outputPrivacyError =
  "Personal data is forbidden in analysis model output";

const maxPercentDecodingPasses = 3;
const percentEscape = /%[0-9a-f]{2}/i;
const literalPercent = /%(?![0-9a-f]{2})/gi;

function inspectPercentDecoded(
  value: string,
  isSafe: (candidate: string) => boolean,
): boolean {
  let candidate = value;
  for (let pass = 0; percentEscape.test(candidate); pass += 1) {
    if (pass === maxPercentDecodingPasses || !isSafe(candidate)) return false;
    try {
      // Keep literal percent signs in prose and those already decoded from %25.
      candidate = decodeURIComponent(candidate.replace(literalPercent, "%25"));
    } catch {
      return false;
    }
  }
  return isSafe(candidate);
}

function hasNoOutputPii(value: string): boolean {
  return inspectPercentDecoded(value, safeDecodedText);
}

// Check each form field before interpreting its contents as another query.
// Punctuation such as "/" or ";" is legal inside the outer key. Decoding the
// entire query first could even turn an encoded character into a separator.
function safeFormFields(fields: URLSearchParams, depth = 0): boolean {
  for (const [name, entry] of fields) {
    if (
      !inspectPercentDecoded(
        name,
        (key) =>
          scanForPii(key).length === 0 &&
          inspectPercentDecoded(
            entry,
            (item) => scanForPii({ [key]: item }).length === 0,
          ),
      )
    ) {
      return false;
    }
    // URLSearchParams decoded this field once, keeping the encoded
    // delimiters of the inner query intact. Inspect that structure too.
    // Plain equations do not introduce new encoding layers. Visit all
    // assignments in one pass so a long chain cannot exhaust the limit.
    if (!/[?&%]/.test(entry)) {
      if (!safeAssignments(entry)) return false;
      continue;
    }
    const query = entry.slice(entry.indexOf("?") + 1);
    if (/[^=\s]=/.test(query)) {
      if (depth >= maxPercentDecodingPasses) return false;
      if (!safeFormFields(new URLSearchParams(query), depth + 1)) return false;
    }
  }
  return true;
}

function safeEmbeddedFields(part: string): boolean {
  if (!part.includes("=")) return true;
  if (!safeFormFields(new URLSearchParams(part))) return false;
  return safeAssignments(part);
}

function safeAssignments(part: string): boolean {
  if (!part.includes("=")) return true;
  // An embedded form can start immediately after another "=".
  const pieces = part.replaceAll("+", " ").split("=");
  for (const [i, key] of pieces.entries()) {
    if (i === pieces.length - 1) break;
    if (scanForPii({ [key]: pieces[i + 1] }).length > 0) return false;
  }
  return true;
}

function safeDecodedText(value: string): boolean {
  if (scanForPii(value).length > 0) return false;
  if (!value.includes("=")) return true;
  for (const token of value.split(/\s+/)) {
    const start = token.indexOf("?");
    if (
      start >= 0 &&
      !safeFormFields(new URLSearchParams(token.slice(start + 1)))
    )
      return false;
  }
  // Inspect nested queries and fragments, then also look for path fields
  // before URL parsing can normalize them away.
  return value
    .split(/[?&#]/)
    .every(
      (part) =>
        safeEmbeddedFields(part) &&
        (!/[;/]/.test(part) || part.split(/[;/]/).every(safeEmbeddedFields)),
    );
}

/** Checks HTTP(S) format and output privacy for an analysis source link. */
export function isSafeAnalysisSourceUrl(value: string): boolean {
  if (
    value.length > 2048 ||
    /[\s\\]/.test(value) ||
    value.search(literalPercent) !== -1
  ) {
    return false;
  }
  const [, authority] = /^https?:\/\/([^/?#]+)/i.exec(value) ?? [];
  if (!authority || authority.includes("@")) return false;

  const url = URL.parse(value);
  if (!url || !safeFormFields(url.searchParams)) return false;

  return inspectPercentDecoded(
    value,
    (candidate) =>
      ![...candidate].some(
        (character) => character < " " || character === "\u007f",
      ) &&
      !/\/\/[^/?#\s]*@/.test(candidate) &&
      safeDecodedText(candidate),
  );
}

const llmDoubtSourceUrlSchema = z
  .string()
  .trim()
  .refine(isSafeAnalysisSourceUrl, outputPrivacyError);

function privateDataFreeText(limit: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .refine(hasNoOutputPii, { message: outputPrivacyError, abort: true });
}

function modelText(limit: number) {
  return privateDataFreeText(limit).refine(
    (value) => inspectPercentDecoded(value, isThematicWording),
    {
      message: "Only the rule evaluator can make administrative claims",
      abort: true,
    },
  );
}

const modelProse = modelText(1000);

/**
 * Closed Zod schema for structured LLM analysis responses via `@ea/ai-port`.
 * Every claim MUST supply a UUID `fragmentId`, a verbatim `quotedText`, and a
 * non-empty `rationale` (verified literally afterwards against stored fragments).
 */
export const llmAnalysisClaimSchema = z
  .object({
    fragmentId: uuid,
    quotedText: z
      .string()
      .min(1)
      .max(2000)
      .refine(hasNoOutputPii, outputPrivacyError),
    rationale: modelProse,
  })
  .strict();

export const llmAnalysisDoubtSchema = z
  .object({
    code: modelText(80).regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/),
    message: modelProse,
    sourceUrl: llmDoubtSourceUrlSchema.nullable().optional(),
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

// Inside the port we have the actual block members and can check redundant
// credit totals. Validate privacy before any transformation and require the
// full prose contract afterwards, including for previously cached replies.
const draftClaim = llmAnalysisClaimSchema.extend({
  rationale: privateDataFreeText(1000),
});
const draftBlock = llmAnalysisBlockSchema.extend({
  claims: z.array(draftClaim).max(30).default([]),
});
export function analysisResponseSchema(
  prepare: (candidate: LlmAnalysisOutput) => LlmAnalysisOutput | null,
) {
  return llmAnalysisOutputSchema
    .extend({
      blocks: z.array(draftBlock).max(50),
    })
    .transform((candidate, context) => {
      const prepared = prepare(candidate);
      if (prepared) return prepared;
      context.addIssue({
        code: "custom",
        message: "Block credits cannot be represented exactly",
      });
      return z.NEVER;
    })
    .refine(
      (output) =>
        output.blocks.every(({ claims }) =>
          claims.every(
            ({ rationale }) => modelProse.safeParse(rationale).success,
          ),
        ),
      "Invalid model rationale",
    );
}
