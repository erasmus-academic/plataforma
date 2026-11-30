import { describe, expect, it } from "vitest";
import { parseWorkerArgs } from "./options.ts";

describe("parseWorkerArgs", () => {
  it("drains once by default", () => {
    expect(parseWorkerArgs([])).toEqual({ mode: "drain", enqueuePing: false });
  });

  it("watches with --watch and queues a ping with --enqueue-ping", () => {
    expect(parseWorkerArgs(["--watch", "--enqueue-ping"])).toEqual({
      mode: "watch",
      enqueuePing: true,
    });
  });

  it("ignores the leading -- that pnpm forwards", () => {
    expect(parseWorkerArgs(["--", "--watch"]).mode).toBe("watch");
  });

  it("rejects unknown flags", () => {
    expect(() => parseWorkerArgs(["--delete-everything"])).toThrow();
  });
});
