import { parseArgs } from "node:util";

export type WorkerOptions = {
  /**
   * "drain": run every job that is due and exit (Container Apps Job).
   * "watch": keep draining every few seconds (local development).
   */
  mode: "drain" | "watch";
  /** Queue one system.ping before draining (smoke test in the cloud). */
  enqueuePing: boolean;
};

export function parseWorkerArgs(argv: readonly string[]): WorkerOptions {
  const { values } = parseArgs({
    args: argv.filter((arg, i) => !(i === 0 && arg === "--")),
    options: {
      watch: { type: "boolean", default: false },
      "enqueue-ping": { type: "boolean", default: false },
    },
    strict: true,
  });
  return {
    mode: values.watch ? "watch" : "drain",
    enqueuePing: values["enqueue-ping"] ?? false,
  };
}
