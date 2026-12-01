import { describe, expect, it, vi } from "vitest";
import { runFirewall } from "../infra/postgres-firewall.mjs";

const broadRule = "AllowAllAzureServicesAndResourcesWithinAzureIps";
const webIp = "192.0.2.10";
const workerIp = "198.51.100.20";
const runnerIp = "203.0.113.30";

function rule(
  name: string,
  startIpAddress: string,
  endIpAddress = startIpAddress,
) {
  return { name, startIpAddress, endIpAddress };
}

function mockAzure({
  web = [webIp] as unknown,
  worker = [workerIp, webIp] as unknown,
  workerDeployed = true,
  rules = [] as ReturnType<typeof rule>[],
  failCreate = false,
  failDiscovery = false,
} = {}) {
  const changes: string[][] = [];
  const az = vi.fn((args: string[]) => {
    if (args[0] === "resource") {
      if (args[1] === "list") {
        if (failDiscovery) throw new Error("Cannot list Jobs");
        return workerDeployed ? ["ea-pruebas-worker"] : [];
      }
      expect(args.slice(-2)).toEqual([
        "--query",
        "properties.outboundIpAddresses",
      ]);
      if (
        args.includes("Microsoft.App/containerApps") &&
        args.includes("ea-pruebas-web")
      ) {
        return web;
      }
      if (
        args.includes("Microsoft.App/jobs") &&
        args.includes("ea-pruebas-worker")
      ) {
        return worker;
      }
      throw new Error("Unexpected resource");
    }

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
    if (operation === "create" && failCreate)
      throw new Error("Azure rejected the rule");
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

describe("PostgreSQL outbound firewall rules (S-03)", () => {
  it("writes the union of both apps' /32s before waiting and pruning obsolete rules", async () => {
    const azure = mockAzure({
      rules: [
        rule(broadRule, "0.0.0.0"),
        rule("ea-outbound-192-0-2-10", webIp, "192.0.2.11"),
        rule("ea-outbound-192-0-2-99", "192.0.2.99"),
        rule("manual", "192.0.2.90"),
        rule("ea-temp-admin-22-1", runnerIp),
      ],
    });
    await runFirewall("sync", [], azure);
    expect(azure.changes).toEqual([
      create("ea-outbound-192-0-2-10", webIp),
      create("ea-outbound-198-51-100-20", workerIp),
      ["wait"],
      ["delete", "--name", broadRule, "--yes"],
      ["delete", "--name", "ea-outbound-192-0-2-99", "--yes"],
      ["wait"],
    ]);
  });

  it("does not mutate or wait if the current rules match", async () => {
    const azure = mockAzure({
      rules: [
        rule("ea-outbound-192-0-2-10", webIp),
        rule("ea-outbound-198-51-100-20", workerIp),
      ],
    });
    await runFirewall("sync", [], azure);
    expect(azure.changes).toEqual([]);
  });

  it("waits before removing the broad rule if a prior run already wrote the /32s", async () => {
    const azure = mockAzure({
      rules: [
        rule(broadRule, "0.0.0.0"),
        rule("ea-outbound-192-0-2-10", webIp),
        rule("ea-outbound-198-51-100-20", workerIp),
      ],
    });
    await runFirewall("sync", [], azure);
    expect(azure.changes).toEqual([
      ["wait"],
      ["delete", "--name", broadRule, "--yes"],
      ["wait"],
    ]);
  });

  it.each(
    [null, [], ["0.0.0.0"], ["2001:db8::1"], [webIp, "invalid"]].map((ips) => ({
      ips,
    })),
  )(
    "keeps the existing rules when an app reports unusable IP data ($ips)",
    async ({ ips }) => {
      const azure = mockAzure({
        worker: ips,
        rules: [rule(broadRule, "0.0.0.0")],
      });
      await expect(runFirewall("sync", [], azure)).rejects.toThrow(
        "IPv4 outbound addresses",
      );
      expect(azure.changes).toEqual([]);
    },
  );

  it("does not treat a failed discovery as an absent worker", async () => {
    const azure = mockAzure({
      failDiscovery: true,
      rules: [rule(broadRule, "0.0.0.0")],
    });
    await expect(runFirewall("sync", [], azure)).rejects.toThrow(
      "Cannot list Jobs",
    );
    expect(azure.changes).toEqual([]);
  });

  it("preserves old rules when a write fails", async () => {
    const azure = mockAzure({
      failCreate: true,
      rules: [rule(broadRule, "0.0.0.0")],
    });
    await expect(runFirewall("sync", [], azure)).rejects.toThrow(
      "Azure rejected",
    );
    expect(azure.changes).toEqual([]);
  });

  it("handles a fresh deployment before the optional worker exists", async () => {
    const azure = mockAzure({ workerDeployed: false });
    await runFirewall("sync", [], azure);
    expect(azure.changes).toEqual([
      create("ea-outbound-192-0-2-10", webIp),
      ["wait"],
    ]);
  });

  it("requires the worker's addresses after deploying the job", async () => {
    const azure = mockAzure({ workerDeployed: false, worker: null });
    await expect(
      runFirewall("sync", ["--require-worker"], azure),
    ).rejects.toThrow("ea-pruebas-worker");
    expect(azure.changes).toEqual([]);
  });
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
    await expect(runFirewall("sync", [], azure)).rejects.toThrow(
      "pruebas PostgreSQL server",
    );
    expect(azure.az).not.toHaveBeenCalled();
  });
});
