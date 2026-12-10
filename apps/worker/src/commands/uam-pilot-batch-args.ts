import { parseArgs } from "node:util";
import {
  type BatchMode,
  type BatchOutputFormat,
  failBatchArgument,
  PilotBatchArgumentError,
  parseAcademicYearArg,
  parseBatchModePositional,
  parseBatchOutputFormatArg,
  parseBoundedIntArg,
  parseLoopbackBaseUrlArg,
  parseNumericCodeArg,
  parseOptionalNonEmptyString,
  parseOptionalUuidArg,
  stripLeadingPnpmSeparator,
} from "./pilot-batch-args-common.ts";

export type UamBatchMode = BatchMode;
export type UamBatchOutputFormat = BatchOutputFormat;
export { PilotBatchArgumentError as UamBatchArgumentError };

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

/**
 * Parses and strictly validates CLI arguments for the UAM pilot batch command.
 * Only bounded academic identifiers are accepted (never arbitrary remote hosts).
 */
export function parseUamPilotBatchArgs(
  argv: readonly string[],
): UamPilotBatchCliOptions {
  const args = stripLeadingPnpmSeparator(argv);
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
    failBatchArgument(
      error instanceof Error ? error.message : "invalid arguments",
    );
  }

  const mode = parseBatchModePositional(parsed.positionals);
  const values = parsed.values;
  const allowLocalTest = Boolean(values["allow-local-test"]);
  const retryFailed = Boolean(values["retry-failed"]);
  const retryUnavailable = Boolean(values["retry-unavailable"]);
  const refresh = Boolean(values.refresh);
  const offline = Boolean(values.offline);
  const manifestPath = parseOptionalNonEmptyString(values.manifest);
  const summaryMarkdownPath = parseOptionalNonEmptyString(
    values["summary-markdown"],
  );

  if (retryUnavailable && !retryFailed) {
    failBatchArgument("--retry-unavailable requires --retry-failed");
  }
  if (
    (retryFailed || retryUnavailable || refresh) &&
    (mode === "preflight" || mode === "verify")
  ) {
    failBatchArgument(`--retry-*/--refresh cannot be used in ${mode} mode`);
  }
  if (offline && mode !== "verify") {
    failBatchArgument("--offline is only supported in verify mode");
  }
  if (offline && !manifestPath) {
    failBatchArgument("--offline requires --manifest <path>");
  }
  if (values["recovery-passes"] !== undefined && mode !== "run") {
    failBatchArgument("--recovery-passes is only supported in run mode");
  }

  const recoveryPasses =
    parseBoundedIntArg(
      typeof values["recovery-passes"] === "string"
        ? values["recovery-passes"]
        : undefined,
      "--recovery-passes",
      0,
      2,
    ) ?? (mode === "run" ? 1 : 0);

  return {
    mode,
    format: parseBatchOutputFormatArg(
      typeof values.format === "string" ? values.format : undefined,
    ),
    academicYear: parseAcademicYearArg(
      typeof values["academic-year"] === "string"
        ? values["academic-year"]
        : "2026-27",
      { allowSingleYear: true },
    ),
    centreCode: parseNumericCodeArg(
      typeof values.centre === "string" ? values.centre : "350",
      "--centre",
      "numeric SIGMA code",
    ),
    planCode: parseNumericCodeArg(
      typeof values.plan === "string" ? values.plan : "771",
      "--plan",
      "numeric SIGMA code",
    ),
    institutionId: parseOptionalUuidArg(
      typeof values["institution-id"] === "string"
        ? values["institution-id"]
        : undefined,
      "--institution-id",
    ),
    expectedCount: parseBoundedIntArg(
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
    uamBaseUrl: parseLoopbackBaseUrlArg(
      typeof values["uam-base-url"] === "string"
        ? values["uam-base-url"]
        : undefined,
      "--uam-base-url",
      allowLocalTest,
    ),
  };
}
