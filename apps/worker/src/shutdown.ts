import type { Logger } from "./log.ts";

export type ShutdownDeps = {
  log: Logger;
  /** Releases resources (timers, connections, in-flight work). */
  stop: () => Promise<void> | void;
  exit: (code: number) => void;
};

/**
 * Builds a signal handler that stops the process once, even if several
 * signals arrive, and exits with 0 on success or 1 if stopping failed.
 */
export function createShutdownHandler({ log, stop, exit }: ShutdownDeps) {
  let shuttingDown = false;
  return async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log("info", "shutdown started", { signal });
    try {
      await stop();
      log("info", "shutdown complete", { signal });
      exit(0);
    } catch (error) {
      log("error", "shutdown failed", {
        signal,
        error: error instanceof Error ? error.name : "unknown",
      });
      exit(1);
    }
  };
}
