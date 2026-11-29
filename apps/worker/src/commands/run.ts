import { parseArgs } from "node:util";
import { closeDb } from "@ea/db";
import { log } from "../log.ts";

/**
 * Runs an admin command. Reads `--email` (and the other `options`), runs
 * `action` and logs only ids: the email address is never printed back.
 */
export async function runCommand<T extends Record<string, string | undefined>>(
  options: Record<string, { type: "string" }>,
  action: (
    values: T & { email: string },
  ) => Promise<Record<string, string | number | null>>,
): Promise<void> {
  // pnpm may forward a leading "--" when called as `pnpm script -- --flag`.
  const args = process.argv
    .slice(2)
    .filter((arg, i) => !(i === 0 && arg === "--"));
  let exitCode = 0;
  try {
    const { values } = parseArgs({
      args,
      options: { email: { type: "string" }, ...options },
      strict: true,
    });
    if (!values.email) throw new Error("--email is required");
    const result = await action(values as T & { email: string });
    log("info", "command done", result);
  } catch (error) {
    // Only the error class: messages could echo input.
    log("error", "command failed", {
      error: error instanceof Error ? error.name : "unknown",
    });
    exitCode = 1;
  } finally {
    await closeDb();
  }
  process.exitCode = exitCode;
}
