import { describe, expect, it } from "vitest";
import {
  parseUamPilotBatchArgs,
  UamBatchArgumentError,
} from "./uam-pilot-batch-args.ts";

describe("parseUamPilotBatchArgs", () => {
  it("parses default academic scope for UAM EPS 350 plan 771 2026-27", () => {
    const parsed = parseUamPilotBatchArgs(["preflight"]);
    expect(parsed).toEqual({
      mode: "preflight",
      format: "json",
      academicYear: "2026-27",
      centreCode: "350",
      planCode: "771",
      institutionId: undefined,
      expectedCount: undefined,
      retryFailed: false,
      retryUnavailable: false,
      refresh: false,
      recoveryPasses: 0,
      noWaitCooldown: false,
      manifestPath: undefined,
      offline: false,
      summaryMarkdownPath: undefined,
      allowLocalTest: false,
      uamBaseUrl: undefined,
    });
  });

  it("handles pnpm leading '--' separator and bounded run options", () => {
    const parsed = parseUamPilotBatchArgs([
      "--",
      "run",
      "--academic-year",
      "2026-27",
      "--centre",
      "350",
      "--plan",
      "771",
      "--institution-id",
      "72AC2CB6-E818-4D8C-A442-1852F95EB13B",
      "--expected-count",
      "40",
      "--retry-failed",
      "--recovery-passes",
      "2",
      "--format",
      "markdown",
      "--manifest",
      "/tmp/uam-40.json",
      "--summary-markdown",
      "/tmp/uam-40.md",
    ]);
    expect(parsed.mode).toBe("run");
    expect(parsed.format).toBe("markdown");
    expect(parsed.institutionId).toBe("72ac2cb6-e818-4d8c-a442-1852f95eb13b");
    expect(parsed.expectedCount).toBe(40);
    expect(parsed.retryFailed).toBe(true);
    expect(parsed.recoveryPasses).toBe(2);
    expect(parsed.manifestPath).toBe("/tmp/uam-40.json");
    expect(parsed.summaryMarkdownPath).toBe("/tmp/uam-40.md");
  });

  it("rejects arbitrary remote --uam-base-url and requires --allow-local-test + loopback", () => {
    expect(() =>
      parseUamPilotBatchArgs([
        "preflight",
        "--uam-base-url",
        "http://127.0.0.1:4000",
      ]),
    ).toThrow(UamBatchArgumentError);

    expect(() =>
      parseUamPilotBatchArgs([
        "preflight",
        "--allow-local-test",
        "--uam-base-url",
        "https://evil.example.com/doa",
      ]),
    ).toThrow(UamBatchArgumentError);

    const local = parseUamPilotBatchArgs([
      "preflight",
      "--allow-local-test",
      "--uam-base-url",
      "http://127.0.0.1:4567/",
    ]);
    expect(local.allowLocalTest).toBe(true);
    expect(local.uamBaseUrl).toBe("http://127.0.0.1:4567");
  });

  it("rejects invalid modes, academic years, codes, UUIDs, and incompatible flags", () => {
    expect(() => parseUamPilotBatchArgs([])).toThrow(UamBatchArgumentError);
    expect(() => parseUamPilotBatchArgs(["publish"])).toThrow(
      UamBatchArgumentError,
    );
    expect(() =>
      parseUamPilotBatchArgs(["preflight", "--academic-year", "2026-29"]),
    ).toThrow(UamBatchArgumentError);
    expect(() =>
      parseUamPilotBatchArgs(["preflight", "--centre", "350;DROP"]),
    ).toThrow(UamBatchArgumentError);
    expect(() =>
      parseUamPilotBatchArgs(["preflight", "--plan", "abc"]),
    ).toThrow(UamBatchArgumentError);
    expect(() =>
      parseUamPilotBatchArgs(["preflight", "--institution-id", "not-a-uuid"]),
    ).toThrow(UamBatchArgumentError);
    expect(() =>
      parseUamPilotBatchArgs(["enqueue", "--retry-unavailable"]),
    ).toThrow(UamBatchArgumentError);
    expect(() => parseUamPilotBatchArgs(["verify", "--retry-failed"])).toThrow(
      UamBatchArgumentError,
    );
    expect(() => parseUamPilotBatchArgs(["verify", "--offline"])).toThrow(
      UamBatchArgumentError,
    );
    expect(() =>
      parseUamPilotBatchArgs(["enqueue", "--recovery-passes", "1"]),
    ).toThrow(UamBatchArgumentError);
    expect(() =>
      parseUamPilotBatchArgs(["run", "--recovery-passes", "5"]),
    ).toThrow(UamBatchArgumentError);
    expect(() =>
      parseUamPilotBatchArgs(["preflight", "--format", "csv"]),
    ).toThrow(UamBatchArgumentError);
  });
});
