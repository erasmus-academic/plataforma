import { closeDb } from "@ea/db";
import { closeJobs } from "@ea/jobs";
import { originHostRateLimiter } from "../origin-host-cadence.ts";
import {
  executeUrjcPilotBatch,
  renderUrjcBatchSummaryMarkdown,
  renderUrjcEnqueueSummaryMarkdown,
  UrjcBatchError,
} from "../urjc-pilot-batch.ts";
import {
  parseUrjcPilotBatchArgs,
  UrjcBatchArgumentError,
} from "./urjc-pilot-batch-args.ts";

// Usage:
//   pnpm sources:urjc-batch preflight [--academic-year 2026-27 --plan 2034 --expected-count 40]
//   pnpm sources:urjc-batch enqueue   [--academic-year 2026-27 --plan 2034 --expected-count 40 --max-new-fetches 15 --manifest /tmp/urjc.json]
//   pnpm sources:urjc-batch run       [--academic-year 2026-27 --plan 2034 --expected-count 40 --recovery-passes 1]
//   pnpm sources:urjc-batch verify    [--academic-year 2026-27 --plan 2034 --expected-count 40 --offline]
//
// In the deployed worker container image:
//   node dist/urjc-pilot-batch.js verify --academic-year 2026-27 --plan 2034 --expected-count 40 --offline --format markdown
//   node dist/urjc-pilot-batch.js run --academic-year 2026-27 --plan 2034 --expected-count 40 --max-new-fetches 15 --format markdown
//
// Strictly uses `ea_app`, never prints secrets, session cookies or raw PDF/PII,
// and never performs automatic human review decisions or catalog/plan mutations.
let exitCode = 0;
try {
  const options = parseUrjcPilotBatchArgs(process.argv.slice(2));
  const result = await executeUrjcPilotBatch(options, {
    rateLimiter: originHostRateLimiter,
  });
  if (options.format === "markdown") {
    const markdown =
      result.payload.command === "enqueue"
        ? renderUrjcEnqueueSummaryMarkdown(result.payload)
        : "verification" in result.payload
          ? renderUrjcBatchSummaryMarkdown(result.payload.verification)
          : renderUrjcBatchSummaryMarkdown(result.payload);
    process.stdout.write(markdown);
  } else {
    process.stdout.write(`${JSON.stringify(result.payload, null, 2)}\n`);
  }
  exitCode = result.exitCode;
} catch (error) {
  const safeMessage =
    error instanceof UrjcBatchArgumentError || error instanceof UrjcBatchError
      ? error.message
      : error instanceof Error
        ? error.name
        : "UnknownError";
  process.stderr.write(
    `${JSON.stringify({ level: "error", message: safeMessage })}\n`,
  );
  exitCode = 1;
} finally {
  await closeJobs().catch(() => {});
  await closeDb().catch(() => {});
}
process.exitCode = exitCode;
