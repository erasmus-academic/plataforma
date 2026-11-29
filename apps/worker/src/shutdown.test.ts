import { describe, expect, it, vi } from "vitest";
import { createShutdownHandler } from "./shutdown.ts";

function setup(stop: () => Promise<void> | void) {
  const log = vi.fn();
  const exit = vi.fn();
  return { log, exit, handler: createShutdownHandler({ log, stop, exit }) };
}

describe("createShutdownHandler", () => {
  it("stops resources and exits with 0", async () => {
    const stop = vi.fn();
    const { handler, exit, log } = setup(stop);
    await handler("SIGTERM");
    expect(stop).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(0);
    expect(log).toHaveBeenCalledWith("info", "shutdown complete", {
      signal: "SIGTERM",
    });
  });

  it("runs only once when several signals arrive", async () => {
    const stop = vi.fn();
    const { handler, exit } = setup(stop);
    await Promise.all([handler("SIGINT"), handler("SIGTERM")]);
    expect(stop).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledOnce();
  });

  it("exits with 1 when stopping fails, without logging the error message", async () => {
    const { handler, exit, log } = setup(() => {
      throw new Error("secret detail");
    });
    await handler("SIGINT");
    expect(exit).toHaveBeenCalledWith(1);
    expect(log).toHaveBeenCalledWith("error", "shutdown failed", {
      signal: "SIGINT",
      error: "Error",
    });
  });
});
