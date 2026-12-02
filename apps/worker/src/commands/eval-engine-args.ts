import { parseArgs } from "node:util";
import {
  DEFAULT_ANALYSIS_TOP_K,
  DEFAULT_EVALUATION_K_VALUES,
  DEFAULT_EVALUATION_MAX_P95_MS,
} from "@ea/engine";

export type EvalEngineCommandOptions = {
  suitePath: string | null;
  validateCsvPath: string | null;
  kValues: number[];
  primaryK: number;
  minRecallAtK: number | undefined;
  maxP95LatencyMs: number;
  aiDisabled: boolean;
  json: boolean;
};

function parsePositiveInt(raw: string, flag: string): number {
  if (!/^[1-9][0-9]{0,6}$/.test(raw)) {
    throw new Error(`${flag} must be a positive integer`);
  }
  return Number.parseInt(raw, 10);
}

function parseKValues(raw: string): number[] {
  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    throw new Error("--k must contain at least one positive integer");
  }
  return [...new Set(parts.map((part) => parsePositiveInt(part, "--k")))].sort(
    (a, b) => a - b,
  );
}

/** Parses CLI flags for the manual I2-11 evaluation gate (`pnpm eval:engine`). */
export function parseEvalEngineArgs(
  argv: readonly string[],
): EvalEngineCommandOptions {
  const args = argv.filter((arg, index) => !(index === 0 && arg === "--"));
  const { values } = parseArgs({
    args,
    options: {
      suite: { type: "string" },
      "validate-csv": { type: "string" },
      k: { type: "string" },
      "primary-k": { type: "string" },
      "min-recall": { type: "string" },
      "max-p95-ms": { type: "string" },
      "ai-disabled": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: false,
  });

  const kValues =
    values.k !== undefined
      ? parseKValues(values.k)
      : [...DEFAULT_EVALUATION_K_VALUES];
  const primaryK =
    values["primary-k"] !== undefined
      ? parsePositiveInt(values["primary-k"], "--primary-k")
      : DEFAULT_ANALYSIS_TOP_K;
  const maxP95LatencyMs =
    values["max-p95-ms"] !== undefined
      ? parsePositiveInt(values["max-p95-ms"], "--max-p95-ms")
      : DEFAULT_EVALUATION_MAX_P95_MS;

  let minRecallAtK: number | undefined;
  if (values["min-recall"] !== undefined) {
    const parsed = Number(values["min-recall"]);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      throw new Error("--min-recall must be a number between 0 and 1");
    }
    minRecallAtK = parsed;
  }

  if (values.suite && values["validate-csv"]) {
    throw new Error("Use either --suite or --validate-csv, not both");
  }

  return {
    suitePath: values.suite ?? null,
    validateCsvPath: values["validate-csv"] ?? null,
    kValues,
    primaryK,
    minRecallAtK,
    maxP95LatencyMs,
    aiDisabled: Boolean(values["ai-disabled"]),
    json: Boolean(values.json),
  };
}
