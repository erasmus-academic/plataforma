import { parseArgs } from "node:util";
import { closeJobs, getJobInfo, systemJobs } from "@ea/jobs";
import { log } from "../log.ts";

// Usage: pnpm jobs:status -- --job system.ping --id <jobId>
// Exits 0 only if that system test job is done (used by the deploy smoke test).
const args = process.argv
  .slice(2)
  .filter((arg, i) => !(i === 0 && arg === "--"));
try {
  const { values } = parseArgs({
    args,
    options: { job: { type: "string" }, id: { type: "string" } },
    strict: true,
  });
  const job = systemJobs.find((candidate) => candidate.name === values.job);
  if (!job) throw new Error("--job must name a system test job");
  if (!values.id) throw new Error("--id is required");
  const info = await getJobInfo(job, values.id);
  log("info", "job status", {
    job: job.name,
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
