import { scanForPii } from "@ea/ai-port";
import { z } from "zod";
import {
  type EvaluationPublicCsvRow,
  type EvaluationScenarioInput,
  evaluationLabelSchema,
  regulatoryEligibilitySchema,
} from "./evaluation-types.ts";

const EXPECTED_CSV_HEADER = "origin_edition_id,destination_edition_id,label";
const OPAQUE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;

export class EvaluationDatasetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvaluationDatasetError";
  }
}

function assertOpaqueId(value: string, field: string, lineNumber: number) {
  if (!OPAQUE_ID_RE.test(value)) {
    throw new EvaluationDatasetError(
      `Line ${lineNumber}: ${field} must be an opaque identifier without whitespace, URLs, or free text`,
    );
  }
  if (scanForPii(value, field).length > 0) {
    throw new EvaluationDatasetError(
      `Line ${lineNumber}: ${field} contains disallowed personal-data patterns`,
    );
  }
}

/**
 * Parses and strictly validates the public 3-column I2-03 evaluation CSV:
 * `origin_edition_id,destination_edition_id,label`.
 * Rejects extra columns, unknown labels, duplicates, free text, URLs, and PII.
 */
export function parsePublicEvaluationCsv(
  rawCsv: string,
): EvaluationPublicCsvRow[] {
  const cleaned = rawCsv.replace(/^\uFEFF/, "");
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    throw new EvaluationDatasetError("Evaluation CSV is empty");
  }
  if (lines[0] !== EXPECTED_CSV_HEADER) {
    throw new EvaluationDatasetError(
      `Evaluation CSV header must be exactly "${EXPECTED_CSV_HEADER}"`,
    );
  }

  const rows: EvaluationPublicCsvRow[] = [];
  const seenPairs = new Set<string>();

  for (let index = 1; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = lines[index] ?? "";
    const columns = rawLine.split(",");
    if (columns.length !== 3) {
      throw new EvaluationDatasetError(
        `Line ${lineNumber}: expected exactly 3 columns (got ${columns.length})`,
      );
    }

    const originEditionId = (columns[0] ?? "").trim();
    const destinationEditionId = (columns[1] ?? "").trim();
    const rawLabel = (columns[2] ?? "").trim();

    assertOpaqueId(originEditionId, "origin_edition_id", lineNumber);
    assertOpaqueId(destinationEditionId, "destination_edition_id", lineNumber);

    if (originEditionId.toLowerCase() === destinationEditionId.toLowerCase()) {
      throw new EvaluationDatasetError(
        `Line ${lineNumber}: origin_edition_id and destination_edition_id must differ`,
      );
    }

    const parsedLabel = evaluationLabelSchema.safeParse(rawLabel);
    if (!parsedLabel.success) {
      throw new EvaluationDatasetError(
        `Line ${lineNumber}: label must be one of equivalente, parcial, no`,
      );
    }

    const pairKey = `${originEditionId.toLowerCase()}\0${destinationEditionId.toLowerCase()}`;
    if (seenPairs.has(pairKey)) {
      throw new EvaluationDatasetError(
        `Line ${lineNumber}: duplicate pair (${originEditionId}, ${destinationEditionId})`,
      );
    }
    seenPairs.add(pairKey);

    rows.push({
      originEditionId,
      destinationEditionId,
      label: parsedLabel.data,
    });
  }

  if (rows.length === 0) {
    throw new EvaluationDatasetError(
      "Evaluation CSV must contain at least one labeled pair",
    );
  }

  return rows;
}

const evaluationPairSchema = z
  .object({
    originEditionId: z.string().min(1),
    destinationEditionId: z.string().min(1),
    label: evaluationLabelSchema,
    periodEligibility: regulatoryEligibilitySchema.optional(),
    languageEligibility: regulatoryEligibilitySchema.optional(),
  })
  .strict();

const evaluationSuiteFileSchema = z
  .object({
    scenarios: z
      .array(
        z
          .object({
            id: z.string().regex(OPAQUE_ID_RE),
            pilot: z.string().min(1).optional(),
            isControl: z.boolean().optional(),
            originEditions: z.array(z.record(z.string(), z.unknown())),
            destinationEditions: z.array(z.record(z.string(), z.unknown())),
            fragments: z.array(z.record(z.string(), z.unknown())),
            rules: z.array(z.record(z.string(), z.unknown())),
            asOf: z.string().min(1),
            scope: z.record(z.string(), z.unknown()),
            mobilityPeriod: z.enum(["S1", "S2", "anual"]),
            studentLanguages: z.array(z.string()),
            accreditedLanguages: z.array(z.string()).optional(),
            referenceLoad: z.record(z.string(), z.unknown()).optional(),
            creditConversions: z
              .array(z.record(z.string(), z.unknown()))
              .optional(),
            conditions: z
              .record(z.string(), z.union([z.boolean(), z.null()]))
              .optional(),
            pairs: z.array(evaluationPairSchema).min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

/**
 * Parses a frozen I2-03 evaluation manifest JSON file for manual execution via
 * `pnpm eval:engine --suite <file.json>`.
 */
export function parseEvaluationSuiteJson(
  rawJson: string,
): EvaluationScenarioInput[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new EvaluationDatasetError("Evaluation suite file is not valid JSON");
  }

  const validated = evaluationSuiteFileSchema.safeParse(parsed);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    const path = issue?.path.join(".") || "root";
    throw new EvaluationDatasetError(
      `Invalid evaluation suite manifest at ${path}: ${issue?.message ?? "validation failed"}`,
    );
  }

  const seenScenarioIds = new Set<string>();
  for (const scenario of validated.data.scenarios) {
    if (seenScenarioIds.has(scenario.id)) {
      throw new EvaluationDatasetError(
        `Duplicate scenario id in evaluation suite: ${scenario.id}`,
      );
    }
    seenScenarioIds.add(scenario.id);
  }

  return validated.data.scenarios as unknown as EvaluationScenarioInput[];
}
