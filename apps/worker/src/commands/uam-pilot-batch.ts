import { closeDb } from "@ea/db";
import { closeJobs } from "@ea/jobs";
import { originHostRateLimiter } from "../origin-host-cadence.ts";
import {
  executeUamPilotBatch,
  renderBatchSummaryMarkdown,
  renderEnqueueSummaryMarkdown,
  UamBatchError,
} from "../uam-pilot-batch.ts";
import {
  parseUamPilotBatchArgs,
  UamBatchArgumentError,
} from "./uam-pilot-batch-args.ts";

// Usage:
//   pnpm sources:uam-batch preflight [--academic-year 2026-27 --centre 350 --plan 771 --expected-count 40]
//   pnpm sources:uam-batch enqueue   [--academic-year 2026-27 --centre 350 --plan 771 --expected-count 40 --manifest /tmp/uam.json]
//   pnpm sources:uam-batch run       [--academic-year 2026-27 --centre 350 --plan 771 --expected-count 40 --recovery-passes 1]
//   pnpm sources:uam-batch verify    [--academic-year 2026-27 --centre 350 --plan 771 --expected-count 40 --manifest /tmp/uam.json --offline]
//
// In the deployed worker container image:
//   node dist/uam-pilot-batch.js run --academic-year 2026-27 --centre 350 --plan 771 --expected-count 40 --format markdown
//
// Strictly uses `ea_app`, never prints secrets or raw HTML/PII, and never
// performs automatic human review decisions or catalog/plan mutations.
let exitCode = 0;
try {
  const options = parseUamPilotBatchArgs(process.argv.slice(2));
  const result = await executeUamPilotBatch(options, {
    rateLimiter: originHostRateLimiter,
  });
  if (options.format === "markdown") {
    const markdown =
      result.payload.command === "enqueue"
        ? renderEnqueueSummaryMarkdown(result.payload)
        : "verification" in result.payload
          ? renderBatchSummaryMarkdown(result.payload.verification)
          : renderBatchSummaryMarkdown(result.payload);
    process.stdout.write(markdown);
  } else {
    process.stdout.write(`${JSON.stringify(result.payload, null, 2)}\n`);
  }
  exitCode = result.exitCode;
} catch (error) {
  const safeMessage =
    error instanceof UamBatchArgumentError || error instanceof UamBatchError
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
