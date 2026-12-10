import { afterEach, describe, expect, it, vi } from "vitest";
import { createPool } from "./client.ts";

describe("createPool", () => {
  afterEach(() => vi.restoreAllMocks());

  it("survives the database dropping an idle connection", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const pool = createPool("postgres://app@127.0.0.1:1/none");
    const dropped = Object.assign(
      new Error("Connection terminated unexpectedly"),
      { code: "57P01" },
    );
    // Without a listener, this would be an uncaught exception.
    expect(() => pool.emit("error", dropped)).not.toThrow();
    expect(log).toHaveBeenCalledWith("database pool error", {
      code: "57P01",
      type: "Error",
    });
    // The message (which may carry personal data) is never logged.
    expect(JSON.stringify(log.mock.calls)).not.toContain("terminated");
    await pool.end();
  });
});
