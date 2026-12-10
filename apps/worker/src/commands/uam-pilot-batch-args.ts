import { parseArgs } from "node:util";

export type UamBatchMode = "preflight" | "enqueue" | "run" | "verify";
export type UamBatchOutputFormat = "json" | "markdown";

export type UamPilotBatchCliOptions = {
  mode: UamBatchMode;
  format: UamBatchOutputFormat;
  academicYear: string;
  centreCode: string;
  planCode: string;
  institutionId?: string;
  expectedCount?: number;
  retryFailed: boolean;
  retryUnavailable: boolean;
  refresh: boolean;
  recoveryPasses: number;
  noWaitCooldown: boolean;
  manifestPath?: string;
  offline: boolean;
  summaryMarkdownPath?: string;
  allowLocalTest: boolean;
  uamBaseUrl?: string;
};

const VALID_MODES = new Set<UamBatchMode>([
  "preflight",
  "enqueue",
  "run",
  "verify",
]);
const VALID_FORMATS = new Set<UamBatchOutputFormat>(["json", "markdown"]);
const ACADEMIC_YEAR_RANGE_PATTERN = /^(\d{4})-(\d{2})$/;
const ACADEMIC_YEAR_SINGLE_PATTERN = /^(\d{4})$/;
const NUMERIC_CODE_PATTERN = /^\d{1,10}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export class UamBatchArgumentError extends Error {
  override name = "UamBatchArgumentError";
}

function fail(message: string): never {
  throw new UamBatchArgumentError(message);
}

function parseAcademicYear(raw: string): string {
  const value = raw.trim();
  const range = ACADEMIC_YEAR_RANGE_PATTERN.exec(value);
  if (range?.[1] && range[2]) {
    const startYear = Number.parseInt(range[1], 10);
    const endSuffix = Number.parseInt(range[2], 10);
    if (startYear < 2000 || startYear > 2100) {
      fail("--academic-year must be between 2000 and 2100");
    }
    if ((startYear + 1) % 100 !== endSuffix) {
      fail("--academic-year must use consecutive years (for example 2026-27)");
    }
    return value;
  }
  const single = ACADEMIC_YEAR_SINGLE_PATTERN.exec(value);
  if (single?.[1]) {
    const startYear = Number.parseInt(single[1], 10);
    if (startYear < 2000 || startYear > 2100) {
      fail("--academic-year must be between 2000 and 2100");
    }
    return value;
  }
  fail("--academic-year must match YYYY-YY or YYYY");
}

function parseNumericCode(raw: string, flag: string): string {
  const value = raw.trim();
  if (!NUMERIC_CODE_PATTERN.test(value)) {
    fail(`${flag} must be a numeric SIGMA code (1 to 10 digits)`);
  }
  return value;
}

function parseOptionalUuid(
  raw: string | undefined,
  flag: string,
): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (!UUID_PATTERN.test(value)) {
    fail(`${flag} must be a valid UUID`);
  }
  return value.toLowerCase();
}

function parseBoundedInt(
  raw: string | undefined,
  flag: string,
  min: number,
  max: number,
): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    fail(`${flag} must be an integer between ${min} and ${max}`);
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail(`${flag} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function parseLoopbackBaseUrl(
  raw: string | undefined,
  allowLocalTest: boolean,
): string | undefined {
  if (raw === undefined) return undefined;
  if (!allowLocalTest) {
    fail("--uam-base-url requires --allow-local-test");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    fail("--uam-base-url must be a valid URL");
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  ) {
    fail("--uam-base-url must point to a loopback address");
  }
  return raw.replace(/\/+$/, "");
}

/**
 * Parses and strictly validates CLI arguments for the UAM pilot batch command.
 * Only bounded academic identifiers are accepted (never arbitrary remote hosts).
 */
export function parseUamPilotBatchArgs(
  argv: readonly string[],
): UamPilotBatchCliOptions {
  const args = argv.filter((arg, i) => !(i === 0 && arg === "--"));
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        "academic-year": { type: "string" },
        centre: { type: "string" },
        plan: { type: "string" },
        "institution-id": { type: "string" },
        "expected-count": { type: "string" },
        "retry-failed": { type: "boolean", default: false },
        "retry-unavailable": { type: "boolean", default: false },
        refresh: { type: "boolean", default: false },
        "recovery-passes": { type: "string" },
        "no-wait-cooldown": { type: "boolean", default: false },
        manifest: { type: "string" },
        offline: { type: "boolean", default: false },
        "summary-markdown": { type: "string" },
        format: { type: "string" },
        "allow-local-test": { type: "boolean", default: false },
        "uam-base-url": { type: "string" },
      },
    });
  } catch (error) {
    fail(error instanceof Error ? error.message : "invalid arguments");
  }

  const rawMode = parsed.positionals[0] as UamBatchMode | undefined;
  if (
    !rawMode ||
    parsed.positionals.length !== 1 ||
    !VALID_MODES.has(rawMode)
  ) {
    fail("mode must be one of: preflight, enqueue, run, verify");
  }

  const values = parsed.values;
  const allowLocalTest = Boolean(values["allow-local-test"]);
  const retryFailed = Boolean(values["retry-failed"]);
  const retryUnavailable = Boolean(values["retry-unavailable"]);
  const refresh = Boolean(values.refresh);
  const offline = Boolean(values.offline);
  const manifestPath =
    typeof values.manifest === "string" && values.manifest.trim().length > 0
      ? values.manifest.trim()
      : undefined;
  const summaryMarkdownPath =
    typeof values["summary-markdown"] === "string" &&
    values["summary-markdown"].trim().length > 0
      ? values["summary-markdown"].trim()
      : undefined;

  if (retryUnavailable && !retryFailed) {
    fail("--retry-unavailable requires --retry-failed");
  }
  if (
    (retryFailed || retryUnavailable || refresh) &&
    (rawMode === "preflight" || rawMode === "verify")
  ) {
    fail(`--retry-*/--refresh cannot be used in ${rawMode} mode`);
  }
  if (offline && rawMode !== "verify") {
    fail("--offline is only supported in verify mode");
  }
  if (offline && !manifestPath) {
    fail("--offline requires --manifest <path>");
  }
  if (values["recovery-passes"] !== undefined && rawMode !== "run") {
    fail("--recovery-passes is only supported in run mode");
  }

  const recoveryPasses =
    parseBoundedInt(
      typeof values["recovery-passes"] === "string"
        ? values["recovery-passes"]
        : undefined,
      "--recovery-passes",
      0,
      2,
    ) ?? (rawMode === "run" ? 1 : 0);

  const rawFormat = (
    typeof values.format === "string" ? values.format.trim() : "json"
  ) as UamBatchOutputFormat;
  if (!VALID_FORMATS.has(rawFormat)) {
    fail("--format must be one of: json, markdown");
  }

  return {
    mode: rawMode,
    format: rawFormat,
    academicYear: parseAcademicYear(
      typeof values["academic-year"] === "string"
        ? values["academic-year"]
        : "2026-27",
    ),
    centreCode: parseNumericCode(
      typeof values.centre === "string" ? values.centre : "350",
      "--centre",
    ),
    planCode: parseNumericCode(
      typeof values.plan === "string" ? values.plan : "771",
      "--plan",
    ),
    institutionId: parseOptionalUuid(
      typeof values["institution-id"] === "string"
        ? values["institution-id"]
        : undefined,
      "--institution-id",
    ),
    expectedCount: parseBoundedInt(
      typeof values["expected-count"] === "string"
        ? values["expected-count"]
        : undefined,
      "--expected-count",
      1,
      500,
    ),
    retryFailed,
    retryUnavailable,
    refresh,
    recoveryPasses,
    noWaitCooldown: Boolean(values["no-wait-cooldown"]),
    manifestPath,
    offline,
    summaryMarkdownPath,
    allowLocalTest,
    uamBaseUrl: parseLoopbackBaseUrl(
      typeof values["uam-base-url"] === "string"
        ? values["uam-base-url"]
        : undefined,
      allowLocalTest,
    ),
  };
}
