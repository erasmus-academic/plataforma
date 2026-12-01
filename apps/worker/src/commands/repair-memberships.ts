import { parseArgs } from "node:util";
import { closeDb } from "@ea/db";
import { repairUsersWithoutMembership } from "@ea/identity";
import { log } from "../log.ts";

// Usage: pnpm admin:repair-memberships
// Grants the initial global student membership to any user left with zero
// rows in identity.membership after an interrupted sign-up (S-08).
const args = process.argv
  .slice(2)
  .filter((arg, i) => !(i === 0 && arg === "--"));

let exitCode = 0;
try {
  parseArgs({ args, options: {}, strict: true });
  const repaired = await repairUsersWithoutMembership();
  for (const item of repaired) {
    log("info", "membership repaired", {
      userId: item.userId,
      membershipId: item.membershipId,
    });
  }
  log("info", "command done", {
    action: "memberships repaired",
    repaired: repaired.length,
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
