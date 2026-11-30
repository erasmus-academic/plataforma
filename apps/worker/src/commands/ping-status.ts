import { parseArgs } from "node:util";
import { closeJobs, getJobInfo, systemPing } from "@ea/jobs";
import { log } from "../log.ts";

// Usage: pnpm jobs:ping-status -- --id <jobId>
// Exits 0 only if that system.ping is done (used by the deploy smoke test).
const args = process.argv
  .slice(2)
  .filter((arg, i) => !(i === 0 && arg === "--"));
try {
  const { values } = parseArgs({
    args,
    options: { id: { type: "string" } },
    strict: true,
  });
  if (!values.id) throw new Error("--id is required");
  const info = await getJobInfo(systemPing, values.id);
  log("info", "system.ping status", {
    jobId: values.id,
    status: info?.status ?? "not_found",
    retryCount: info?.retryCount ?? null,
  });
  process.exitCode = info?.status === "done" ? 0 : 2;
} catch (error) {
  log("error", "command failed", {
    error: error instanceof Error ? error.name : "unknown",
  });
  process.exitCode = 1;
} finally {
  await closeJobs();
}
