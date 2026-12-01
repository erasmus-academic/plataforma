import { parseArgs } from "node:util";
import { closeDb } from "@ea/db";
import { pruneExpiredIdentityData } from "@ea/identity";
import { log } from "../log.ts";

// Usage: pnpm admin:prune-identity
// Deletes expired sessions, expired verification tokens and stale rate-limit
// buckets (S-07). Never touches audit.event.
const args = process.argv
  .slice(2)
  .filter((arg, i) => !(i === 0 && arg === "--"));

let exitCode = 0;
try {
  parseArgs({ args, options: {}, strict: true });
  const result = await pruneExpiredIdentityData();
  log("info", "command done", {
    action: "identity retention pruned",
    ...result,
  });
} catch (error) {
  log("error", "command failed", {
    error: error instanceof Error ? error.name : "unknown",
  });
  exitCode = 1;
} finally {
  await closeDb();
}
process.exitCode = exitCode;
