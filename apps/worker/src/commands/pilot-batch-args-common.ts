export type BatchMode = "preflight" | "enqueue" | "run" | "verify";
export type BatchOutputFormat = "json" | "markdown";

export const VALID_BATCH_MODES = new Set<BatchMode>([
  "preflight",
  "enqueue",
  "run",
  "verify",
]);
export const VALID_BATCH_FORMATS = new Set<BatchOutputFormat>([
  "json",
  "markdown",
]);

const ACADEMIC_YEAR_RANGE_PATTERN = /^(\d{4})-(\d{2})$/;
const ACADEMIC_YEAR_SINGLE_PATTERN = /^(\d{4})$/;
const NUMERIC_CODE_PATTERN = /^\d{1,10}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export class PilotBatchArgumentError extends Error {
  override name = "PilotBatchArgumentError";
}

export function failBatchArgument(message: string): never {
  throw new PilotBatchArgumentError(message);
}

export function stripLeadingPnpmSeparator(argv: readonly string[]): string[] {
  return argv.filter((arg, i) => !(i === 0 && arg === "--"));
}

export function parseAcademicYearArg(
  raw: string,
  options: { allowSingleYear: boolean },
): string {
  const value = raw.trim();
  const range = ACADEMIC_YEAR_RANGE_PATTERN.exec(value);
  if (range?.[1] && range[2]) {
    const startYear = Number.parseInt(range[1], 10);
    const endSuffix = Number.parseInt(range[2], 10);
    if (startYear < 2000 || startYear > 2100) {
      failBatchArgument("--academic-year must be between 2000 and 2100");
    }
    if ((startYear + 1) % 100 !== endSuffix) {
      failBatchArgument(
        "--academic-year must use consecutive years (for example 2026-27)",
      );
    }
    return value;
  }
  if (options.allowSingleYear) {
    const single = ACADEMIC_YEAR_SINGLE_PATTERN.exec(value);
    if (single?.[1]) {
      const startYear = Number.parseInt(single[1], 10);
      if (startYear < 2000 || startYear > 2100) {
        failBatchArgument("--academic-year must be between 2000 and 2100");
      }
      return value;
    }
    failBatchArgument("--academic-year must match YYYY-YY or YYYY");
  }
  failBatchArgument("--academic-year must match YYYY-YY (for example 2026-27)");
}

export function parseNumericCodeArg(
  raw: string,
  flag: string,
  description: string,
): string {
  const value = raw.trim();
  if (!NUMERIC_CODE_PATTERN.test(value)) {
    failBatchArgument(`${flag} must be a ${description} (1 to 10 digits)`);
  }
  return value;
}

export function parseOptionalUuidArg(
  raw: string | undefined,
  flag: string,
): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (!UUID_PATTERN.test(value)) {
    failBatchArgument(`${flag} must be a valid UUID`);
  }
  return value.toLowerCase();
}

export function parseBoundedIntArg(
  raw: string | undefined,
  flag: string,
  min: number,
  max: number,
): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    failBatchArgument(`${flag} must be an integer between ${min} and ${max}`);
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    failBatchArgument(`${flag} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function parseLoopbackBaseUrlArg(
  raw: string | undefined,
  flag: string,
  allowLocalTest: boolean,
): string | undefined {
  if (raw === undefined) return undefined;
  if (!allowLocalTest) {
    failBatchArgument(`${flag} requires --allow-local-test`);
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    failBatchArgument(`${flag} must be a valid URL`);
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  ) {
    failBatchArgument(`${flag} must point to a loopback address`);
  }
  return raw.replace(/\/+$/, "");
}

export function parseBatchModePositional(
  positionals: readonly string[],
): BatchMode {
  const rawMode = positionals[0] as BatchMode | undefined;
  if (!rawMode || positionals.length !== 1 || !VALID_BATCH_MODES.has(rawMode)) {
    failBatchArgument("mode must be one of: preflight, enqueue, run, verify");
  }
  return rawMode;
}

export function parseBatchOutputFormatArg(
  raw: string | undefined,
): BatchOutputFormat {
  const rawFormat = (
    typeof raw === "string" ? raw.trim() : "json"
  ) as BatchOutputFormat;
  if (!VALID_BATCH_FORMATS.has(rawFormat)) {
    failBatchArgument("--format must be one of: json, markdown");
  }
  return rawFormat;
}

export function parseOptionalNonEmptyString(raw: unknown): string | undefined {
  return typeof raw === "string" && raw.trim().length > 0
    ? raw.trim()
    : undefined;
}
