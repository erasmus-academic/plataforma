import * as sentry from "@sentry/node-core/light";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createErrorReporter } from "./index.ts";

vi.mock("@sentry/node-core/light", { spy: true });

describe("error reporter DSN validation", () => {
  const send = vi.fn(async () => ({}));

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sentry.makeNodeTransport).mockReturnValue({
      send,
      flush: async () => true,
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([
    "not-a-dsn-private-fixture",
    "https://telemetry.example.test/1",
    "https://invalid-key@telemetry.example.test/1",
    "ftp://public@telemetry.example.test/1",
    "https://public@telemetry.example.test:65536/1",
    "https://public@telemetry.example.test/not-a-project",
    "https://public@telemetry.example.test/1?fixture=private",
  ])("disables reporting silently for malformed DSN %j", async (dsn) => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const reporter = await createErrorReporter(dsn, "worker");
    reporter?.capture(new Error("Fixture error"));
    await reporter?.flush();

    expect(consoleError).not.toHaveBeenCalled();
    expect(sentry.LightNodeClient).not.toHaveBeenCalled();
    expect(sentry.makeNodeTransport).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(reporter).toBeUndefined();
  });

  it.each([
    " https://public@telemetry.example.test/1 ",
    "http://public:secret@[::1]:9000/sentry/42",
  ])("sends errors for a valid DSN %j", async (dsn) => {
    const reporter = await createErrorReporter(dsn, "worker");
    expect(reporter).toBeDefined();
    reporter?.capture(new Error("Fixture error"));
    await reporter?.flush();

    expect(send).toHaveBeenCalledTimes(1);
  });
});
