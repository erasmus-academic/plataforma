import { describe, expect, it } from "vitest";
import { addDays, checkSeedEnvironment } from "./seed-demo-guard.ts";

const local = "postgres://ea_app:x@localhost:5434/ea";

describe("checkSeedEnvironment (M6-03b)", () => {
  it("accepts a local database outside production", () => {
    expect(checkSeedEnvironment({ DATABASE_URL: local })).toEqual({
      ok: true,
    });
    expect(
      checkSeedEnvironment({
        DATABASE_URL: "postgres://u:p@127.0.0.1/ea",
        NODE_ENV: "development",
      }),
    ).toEqual({ ok: true });
  });

  it("refuses production even with a local database", () => {
    expect(
      checkSeedEnvironment({ DATABASE_URL: local, NODE_ENV: "production" }),
    ).toEqual({ ok: false, reason: "production" });
  });

  it("refuses remote, missing or malformed database URLs", () => {
    expect(
      checkSeedEnvironment({
        DATABASE_URL:
          "postgres://u:p@ea-pruebas.postgres.database.azure.com/ea",
      }),
    ).toEqual({ ok: false, reason: "remote_database" });
    expect(
      checkSeedEnvironment({ DATABASE_URL: "postgres://u:p@db:5432/ea" }),
    ).toEqual({ ok: false, reason: "remote_database" });
    expect(checkSeedEnvironment({})).toEqual({
      ok: false,
      reason: "missing_database_url",
    });
    expect(checkSeedEnvironment({ DATABASE_URL: "not a url" })).toEqual({
      ok: false,
      reason: "invalid_database_url",
    });
  });
});

describe("addDays", () => {
  it("crosses month and year boundaries", () => {
    expect(addDays("2026-12-28", 9)).toBe("2027-01-06");
    expect(addDays("2026-12-06", 0)).toBe("2026-12-06");
  });
});
