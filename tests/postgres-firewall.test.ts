import { describe, expect, it, vi } from "vitest";
import { runFirewall } from "../infra/postgres-firewall.mjs";

const broadRule = "AllowAllAzureServicesAndResourcesWithinAzureIps";
const webIp = "192.0.2.10";
const runnerIp = "203.0.113.30";

function rule(
  name: string,
  startIpAddress: string,
  endIpAddress = startIpAddress,
) {
  return { name, startIpAddress, endIpAddress };
}

function mockAzure({
  rules = [] as ReturnType<typeof rule>[],
  failDelete,
}: {
  rules?: ReturnType<typeof rule>[];
  failDelete?: string;
} = {}) {
  const changes: string[][] = [];
  const az = vi.fn((args: string[]) => {
    expect(args.slice(0, 3)).toEqual([
      "postgres",
      "flexible-server",
      "firewall-rule",
    ]);
    expect(args.slice(4, 8)).toEqual([
      "--resource-group",
      "ea-pruebas",
      "--server-name",
      "ea-pruebas-pg-example",
    ]);
    const operation = args[3];
    if (operation === "list") return rules;
    if (operation === "delete" && args[9] === failDelete)
      throw new Error("Azure rejected the deletion");
    changes.push([operation, ...args.slice(8)]);
    return null;
  });
  const wait = vi.fn(async () => {
    changes.push(["wait"]);
  });
  const env = {
    RESOURCE_GROUP: "ea-pruebas",
    PG_SERVER: "ea-pruebas-pg-example",
    GITHUB_RUN_ID: "23",
    GITHUB_RUN_ATTEMPT: "2",
  };
  return { az, changes, wait, env };
}

function create(name: string, ip: string) {
  return [
    "create",
    "--name",
    name,
    "--start-ip-address",
    ip,
    "--end-ip-address",
    ip,
  ];
}

describe("PostgreSQL firewall check (S-03, AR-14)", () => {
  it("accepts the Azure-wide rule and temporary runner /32 rules without writing or waiting", async () => {
    const azure = mockAzure({
      rules: [
        rule(broadRule, "0.0.0.0"),
        rule("ea-temp-worker-23-2", runnerIp),
        rule("ea-temp-admin-22-1", runnerIp),
      ],
    });
    await runFirewall("check", [], azure);
    expect(azure.az).toHaveBeenCalledTimes(1);
    expect(azure.changes).toEqual([]);
    expect(azure.wait).not.toHaveBeenCalled();
  });

  it.each([
    { rules: [rule("ea-outbound-192-0-2-10", webIp)] },
    { rules: [rule(broadRule, "0.0.0.0", "255.255.255.255")] },
  ])(
    "requires the Azure-wide rule with the expected range",
    async ({ rules }) => {
      const azure = mockAzure({ rules });
      await expect(runFirewall("check", [], azure)).rejects.toThrow(broadRule);
      expect(azure.changes).toEqual([]);
    },
  );

  it("removes only the legacy outbound rules and waits once after deletion", async () => {
    const azure = mockAzure({
      rules: [
        rule(broadRule, "0.0.0.0"),
        rule("ea-outbound-192-0-2-10", webIp),
        rule("ea-outbound-192-0-2-99", "192.0.2.99", "192.0.2.100"),
        rule("manual", "192.0.2.90"),
        rule("ea-temp-deploy-23-2", runnerIp),
      ],
    });
    await runFirewall("check", [], azure);
    expect(azure.changes).toEqual([
      ["delete", "--name", "ea-outbound-192-0-2-10", "--yes"],
      ["delete", "--name", "ea-outbound-192-0-2-99", "--yes"],
      ["wait"],
    ]);
  });

  it("waits for completed deletions if removing a later rule fails", async () => {
    const failedRule = "ea-outbound-192-0-2-99";
    const azure = mockAzure({
      rules: [
        rule(broadRule, "0.0.0.0"),
        rule("ea-outbound-192-0-2-10", webIp),
        rule(failedRule, "192.0.2.99"),
      ],
      failDelete: failedRule,
    });
    await expect(runFirewall("check", [], azure)).rejects.toThrow(
      "Azure rejected the deletion",
    );
    expect(azure.changes).toEqual([
      ["delete", "--name", "ea-outbound-192-0-2-10", "--yes"],
      ["wait"],
    ]);
  });

  it.each([
    ["0.0.0.0", "255.255.255.255"],
    ["203.0.113.1", "203.0.113.2"],
    ["0.0.0.0", "0.0.0.0"],
  ])(
    "rejects unexpected access for %s–%s without deleting the rule",
    async (start, end) => {
      const azure = mockAzure({
        rules: [rule(broadRule, "0.0.0.0"), rule("unexpected", start, end)],
      });
      await expect(runFirewall("check", [], azure)).rejects.toThrow(
        "Check: unexpected",
      );
      expect(azure.changes).toEqual([]);
    },
  );
});

describe("temporary PostgreSQL runner access (S-03)", () => {
  const rules = [
    rule("runner-10", runnerIp),
    rule("worker-11", runnerIp),
    rule("admin-12", runnerIp),
    rule("ea-temp-admin-21-1", runnerIp),
    rule("ea-temp-deploy-23-1", runnerIp),
    rule("ea-temp-deploy-23-2", runnerIp),
    rule("ea-temp-manual-23-2", runnerIp),
    rule("admin-office", runnerIp),
    rule("ea-outbound-192-0-2-10", webIp),
    rule(broadRule, "0.0.0.0"),
  ];

  it("reaps orphaned rules from all three serialized jobs before opening an exact /32", async () => {
    const azure = mockAzure({ rules });
    await runFirewall("open", ["worker", runnerIp], azure);
    expect(azure.changes).toEqual([
      ...rules
        .slice(0, 6)
        .map(({ name }) => ["delete", "--name", name, "--yes"]),
      create("ea-temp-worker-23-2", runnerIp),
    ]);
  });

  it("closes only this run and attempt's firewall rule", async () => {
    const azure = mockAzure({ rules });
    await runFirewall("close", ["deploy"], azure);
    expect(azure.changes).toEqual([
      ["delete", "--name", "ea-temp-deploy-23-2", "--yes"],
    ]);
  });

  it("can close an absent rule after an interrupted opening", async () => {
    const azure = mockAzure();
    await runFirewall("close", ["admin"], azure);
    expect(azure.changes).toEqual([]);
  });

  it.each(["0.0.0.0", "127.1", "2001:db8::1", "192.0.2.4/32"])(
    "refuses an unsafe or malformed runner IP (%s) before touching Azure",
    async (ip) => {
      const azure = mockAzure();
      await expect(runFirewall("open", ["admin", ip], azure)).rejects.toThrow(
        "Invalid runner IPv4",
      );
      expect(azure.az).not.toHaveBeenCalled();
    },
  );

  it("rejects operation outside the pruebas environment before touching Azure", async () => {
    const azure = mockAzure();
    azure.env.RESOURCE_GROUP = "ea-production";
    await expect(runFirewall("check", [], azure)).rejects.toThrow(
      "pruebas PostgreSQL server",
    );
    expect(azure.az).not.toHaveBeenCalled();
  });
});
