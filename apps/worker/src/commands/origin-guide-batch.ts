import { parseArgs } from "node:util";
import { closeDb } from "@ea/db";
import { closeJobs } from "@ea/jobs";
import {
  executeOriginGuideBatch,
  OriginGuideBatchBusyError,
} from "../origin-guide-batch.ts";
import { readOriginGuideManifest } from "../origin-guide-manifest.ts";
import { failPilotBatch, PilotBatchError } from "../pilot-batch-core.ts";

const stopping = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => stopping.abort());
}

function parseInteger(value: string, option: string, max: number) {
  const number = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    number > max
  ) {
    failPilotBatch(`${option} must be an integer from 1 to ${max}`);
  }
  return number;
}

try {
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2).filter((arg, i) => i !== 0 || arg !== "--"),
    allowPositionals: true,
    options: {
      manifest: { type: "string" },
      cursor: { type: "string" },
      limit: { type: "string", default: "15" },
      "max-jobs": { type: "string", default: "40" },
      "budget-seconds": { type: "string", default: "420" },
      "retry-failed": { type: "boolean", default: false },
      "recover-attempt": { type: "string" },
    },
  });
  const [command] = positionals;
  if (
    positionals.length !== 1 ||
    (command !== "preflight" && command !== "enqueue" && command !== "run") ||
    !values.manifest
  ) {
    failPilotBatch(
      "Usage: sources:origin-batch <preflight|enqueue|run> --manifest <file>",
    );
  }
  const input = await readOriginGuideManifest(values.manifest);
  const result = await executeOriginGuideBatch(input, {
    command,
    cursor: values.cursor,
    limit: parseInteger(values.limit, "--limit", 100),
    maxJobs: parseInteger(values["max-jobs"], "--max-jobs", 200),
    budgetSeconds: parseInteger(
      values["budget-seconds"],
      "--budget-seconds",
      1200,
    ),
    retryFailed: values["retry-failed"],
    recoverAttemptId: values["recover-attempt"],
    signal: stopping.signal,
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (error) {
  const busy = error instanceof OriginGuideBatchBusyError;
  const message =
    error instanceof PilotBatchError || busy
      ? error.message
      : error instanceof Error
        ? error.name
        : "UnknownError";
  process.stderr.write(`${JSON.stringify({ level: "error", message })}\n`);
  process.exitCode = busy ? 75 : 1;
} finally {
  await closeJobs();
  await closeDb();
}
