import { log } from "./log.ts";
import { createShutdownHandler } from "./shutdown.ts";

// The timer keeps the event loop alive until job processing exists.
const keepAlive = setInterval(() => {}, 60_000);

const shutdown = createShutdownHandler({
  log,
  stop: () => clearInterval(keepAlive),
  exit: (code) => process.exit(code),
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => void shutdown(signal));
}

log("info", "worker started", { pid: process.pid, node: process.version });
