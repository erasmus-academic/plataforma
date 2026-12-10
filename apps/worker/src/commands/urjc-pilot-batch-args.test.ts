import { describe, expect, it } from "vitest";
import {
  parseUrjcPilotBatchArgs,
  UrjcBatchArgumentError,
} from "./urjc-pilot-batch-args.ts";

describe("parseUrjcPilotBatchArgs", () => {
  it("parses default academic scope for URJC plan 2034 course 2026-27", () => {
    const parsed = parseUrjcPilotBatchArgs(["preflight"]);
    expect(parsed).toEqual({
      mode: "preflight",
      format: "json",
      academicYear: "2026-27",
      planCode: "2034",
      institutionId: undefined,
      expectedCount: undefined,
      maxNewFetches: undefined,
      retryFailed: false,
      retryUnavailable: false,
      refresh: false,
      recoveryPasses: 0,
      noWaitCooldown: false,
      manifestPath: undefined,
      offline: false,
      summaryMarkdownPath: undefined,
      allowLocalTest: false,
      urjcBaseUrl: undefined,
    });
  });

  it("handles pnpm leading '--' separator, run flags, and offline verify without manifest", () => {
    const runParsed = parseUrjcPilotBatchArgs([
      "--",
      "run",
      "--academic-year",
      "2026-27",
      "--plan",
      "2034",
      "--institution-id",
      "72AC2CB6-E818-4D8C-A442-1852F95EB13B",
      "--expected-count",
      "40",
      "--max-new-fetches",
      "15",
      "--retry-failed",
      "--recovery-passes",
      "2",
      "--format",
      "markdown",
      "--manifest",
      "/tmp/urjc-40.json",
      "--summary-markdown",
      "/tmp/urjc-40.md",
    ]);
    expect(runParsed.mode).toBe("run");
    expect(runParsed.format).toBe("markdown");
    expect(runParsed.institutionId).toBe(
      "72ac2cb6-e818-4d8c-a442-1852f95eb13b",
    );
    expect(runParsed.expectedCount).toBe(40);
    expect(runParsed.maxNewFetches).toBe(15);
    expect(runParsed.retryFailed).toBe(true);
    expect(runParsed.recoveryPasses).toBe(2);
    expect(runParsed.manifestPath).toBe("/tmp/urjc-40.json");
    expect(runParsed.summaryMarkdownPath).toBe("/tmp/urjc-40.md");

    const offlineVerify = parseUrjcPilotBatchArgs([
      "verify",
      "--academic-year",
      "2026-27",
      "--plan",
      "2034",
      "--expected-count",
      "40",
      "--offline",
    ]);
    expect(offlineVerify.mode).toBe("verify");
    expect(offlineVerify.offline).toBe(true);
    expect(offlineVerify.manifestPath).toBeUndefined();
  });

  it("rejects arbitrary remote --urjc-base-url and requires --allow-local-test + loopback", () => {
    expect(() =>
      parseUrjcPilotBatchArgs([
        "preflight",
        "--urjc-base-url",
        "http://127.0.0.1:4000",
      ]),
    ).toThrow(UrjcBatchArgumentError);

    expect(() =>
      parseUrjcPilotBatchArgs([
        "preflight",
        "--allow-local-test",
        "--urjc-base-url",
        "https://gestion3.urjc.es/guiasdocentes",
      ]),
    ).toThrow(UrjcBatchArgumentError);

    const local = parseUrjcPilotBatchArgs([
      "preflight",
      "--allow-local-test",
      "--urjc-base-url",
      "http://127.0.0.1:4567/guiasdocentes/",
    ]);
    expect(local.allowLocalTest).toBe(true);
    expect(local.urjcBaseUrl).toBe("http://127.0.0.1:4567/guiasdocentes");
  });

  it("rejects single-year format, invalid plans, unknown flags, and incompatible options", () => {
    expect(() => parseUrjcPilotBatchArgs([])).toThrow(UrjcBatchArgumentError);
    expect(() => parseUrjcPilotBatchArgs(["publish"])).toThrow(
      UrjcBatchArgumentError,
    );
    expect(() =>
      parseUrjcPilotBatchArgs(["preflight", "--academic-year", "2026"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() =>
      parseUrjcPilotBatchArgs(["preflight", "--academic-year", "2026-29"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() =>
      parseUrjcPilotBatchArgs(["preflight", "--plan", "2034;DROP"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() =>
      parseUrjcPilotBatchArgs(["preflight", "--centre", "350"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() =>
      parseUrjcPilotBatchArgs(["preflight", "--institution-id", "not-a-uuid"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() =>
      parseUrjcPilotBatchArgs(["enqueue", "--retry-unavailable"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() => parseUrjcPilotBatchArgs(["verify", "--retry-failed"])).toThrow(
      UrjcBatchArgumentError,
    );
    expect(() =>
      parseUrjcPilotBatchArgs(["verify", "--max-new-fetches", "15"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() => parseUrjcPilotBatchArgs(["enqueue", "--offline"])).toThrow(
      UrjcBatchArgumentError,
    );
    expect(() =>
      parseUrjcPilotBatchArgs(["enqueue", "--recovery-passes", "1"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() =>
      parseUrjcPilotBatchArgs(["run", "--recovery-passes", "5"]),
    ).toThrow(UrjcBatchArgumentError);
    expect(() =>
      parseUrjcPilotBatchArgs(["preflight", "--format", "csv"]),
    ).toThrow(UrjcBatchArgumentError);
  });
});
