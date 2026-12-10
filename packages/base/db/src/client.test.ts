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

  it("strips non-SQLSTATE codes and never logs error details or personal data", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const pool = createPool("postgres://ea_app:secret-pass@127.0.0.1:1/none");

    const networkError = Object.assign(
      new Error("read ECONNRESET for student@example.test"),
      {
        code: "ECONNRESET",
        detail: "Key (email)=(student@example.test) already exists",
        query:
          "SELECT * FROM identity.user WHERE email = 'student@example.test'",
      },
    );
    expect(() => pool.emit("error", networkError)).not.toThrow();
    expect(log).toHaveBeenLastCalledWith("database pool error", {
      code: undefined,
      type: "Error",
    });

    const malformedCodeError = Object.assign(new Error("bad code"), {
      code: "57P01 student@example.test",
    });
    expect(() => pool.emit("error", malformedCodeError)).not.toThrow();
    expect(log).toHaveBeenLastCalledWith("database pool error", {
      code: undefined,
      type: "Error",
    });

    // Non-Error values (including strings with personal data) are also redacted.
    expect(() =>
      pool.emit("error", "raw student@example.test error" as unknown as Error),
    ).not.toThrow();
    expect(log).toHaveBeenLastCalledWith("database pool error", {
      code: undefined,
      type: "UnknownError",
    });

    const serialized = JSON.stringify(log.mock.calls);
    expect(serialized).not.toContain("student@example.test");
    expect(serialized).not.toContain("ECONNRESET");
    expect(serialized).not.toContain("secret-pass");
    expect(serialized).not.toContain("SELECT");
    await pool.end();
  });
});
