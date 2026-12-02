import { describe, expect, it, vi } from "vitest";
import {
  buildRestoreServerName,
  resolveRestoreTime,
  runRestoreDrill,
} from "../infra/postgres-restore-drill.mjs";

const NOW = new Date("2026-12-02T18:00:00.000Z");
const EARLIEST = "2026-11-26T18:00:00.000Z";
const LATEST_BACKUP = "2026-12-02T03:00:00.000Z";
const RUNNER_IP = "203.0.113.42";
const SOURCE_SERVER = "ea-pruebas-pg-abc123";
const SOURCE_SERVER_ID = `/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/ea-pruebas/providers/Microsoft.DBforPostgreSQL/flexibleServers/${SOURCE_SERVER}`;
const STORAGE_ACCOUNT = "eapruebasstabc123";

function mockAzure({
  backupRetentionDays = 7,
  earliestRestoreDate = EARLIEST,
  backups = [{ name: "daily-1", properties: { completedTime: LATEST_BACKUP } }],
  servers = [{ name: SOURCE_SERVER }],
  blobSoftDelete = { enabled: true, days: 7 },
  restoredFqdn = "ea-pruebas-pg-restore-99-1.postgres.database.azure.com",
} = {}) {
  const calls: string[][] = [];
  const az = vi.fn((args: string[]) => {
    calls.push(args);
    if (args[0] === "rest" && args[1] === "--method" && args[2] === "get") {
      const url = args[args.indexOf("--url") + 1];
      if (
        url ===
        `https://management.azure.com${SOURCE_SERVER_ID}/backups?api-version=2024-08-01`
      ) {
        return { value: backups };
      }
    }
    if (args[0] === "postgres" && args[1] === "flexible-server") {
      const sub = args[2];
      if (sub === "show") {
        const nameIndex = args.indexOf("--name");
        const serverName = nameIndex >= 0 ? args[nameIndex + 1] : SOURCE_SERVER;
        if (serverName.startsWith("ea-pruebas-pg-restore-")) {
          return {
            name: serverName,
            fullyQualifiedDomainName: restoredFqdn,
          };
        }
        return {
          id: SOURCE_SERVER_ID,
          name: SOURCE_SERVER,
          state: "Ready",
          administratorLogin: "eaadmin",
          fullyQualifiedDomainName: `${SOURCE_SERVER}.postgres.database.azure.com`,
          backup: {
            backupRetentionDays,
            earliestRestoreDate,
            geoRedundantBackup: "Disabled",
          },
        };
      }
      if (sub === "list") {
        return servers;
      }
      if (sub === "restore") {
        return {
          name: args[args.indexOf("--name") + 1],
          fullyQualifiedDomainName: restoredFqdn,
        };
      }
      if (sub === "parameter" || sub === "firewall-rule" || sub === "delete") {
        return null;
      }
    }
    if (
      args[0] === "storage" &&
      args[1] === "account" &&
      args[2] === "blob-service-properties" &&
      args[3] === "show"
    ) {
      return {
        deleteRetentionPolicy: blobSoftDelete,
      };
    }
    throw new Error(`Unexpected az invocation: ${args.join(" ")}`);
  });

  const env = {
    RESOURCE_GROUP: "ea-pruebas",
    PG_SERVER: SOURCE_SERVER,
    STORAGE_ACCOUNT,
    GITHUB_RUN_ID: "99",
    GITHUB_RUN_ATTEMPT: "1",
  };

  return { az, calls, env, now: () => NOW };
}

describe("resolveRestoreTime (S-10, RPO 24h)", () => {
  it("selects a default restore point 15 minutes before now within the 24h RPO", () => {
    const result = resolveRestoreTime({
      now: NOW,
      earliestRestoreDate: EARLIEST,
      latestBackupTime: LATEST_BACKUP,
      targetRestoreTime: undefined,
    });
    expect(result).toEqual({
      restoreTimeIso: "2026-12-02T17:45:00.000Z",
      rpoMinutes: 15,
      earliestRestoreDateIso: EARLIEST,
      latestBackupTimeIso: LATEST_BACKUP,
      backupAgeMinutes: 900,
    });
  });

  it("clamps the default restore point to earliestRestoreDate on a fresh server", () => {
    const result = resolveRestoreTime({
      now: NOW,
      earliestRestoreDate: "2026-12-02T17:52:00.000Z",
      latestBackupTime: "2026-12-02T17:50:00.000Z",
      targetRestoreTime: undefined,
    });
    expect(result.restoreTimeIso).toBe("2026-12-02T17:52:00.000Z");
    expect(result.rpoMinutes).toBe(8);
  });

  it("rejects a requested restore point older than the 24h RPO", () => {
    expect(() =>
      resolveRestoreTime({
        now: NOW,
        earliestRestoreDate: EARLIEST,
        latestBackupTime: LATEST_BACKUP,
        targetRestoreTime: "2026-12-01T17:59:00.000Z",
      }),
    ).toThrow("exceeds the 24h RPO");
  });

  it("rejects a stale daily snapshot older than 30h", () => {
    expect(() =>
      resolveRestoreTime({
        now: NOW,
        earliestRestoreDate: EARLIEST,
        latestBackupTime: "2026-12-01T11:00:00.000Z",
        targetRestoreTime: undefined,
      }),
    ).toThrow("older than 30h");
  });

  it("rejects restore times preceding earliestRestoreDate or in the future", () => {
    expect(() =>
      resolveRestoreTime({
        now: NOW,
        earliestRestoreDate: EARLIEST,
        latestBackupTime: LATEST_BACKUP,
        targetRestoreTime: "2026-11-25T18:00:00.000Z",
      }),
    ).toThrow("precedes earliestRestoreDate");

    expect(() =>
      resolveRestoreTime({
        now: NOW,
        earliestRestoreDate: EARLIEST,
        latestBackupTime: LATEST_BACKUP,
        targetRestoreTime: "2026-12-02T18:05:00.000Z",
      }),
    ).toThrow("in the future");
  });
});

describe("PostgreSQL restore drill (S-10)", () => {
  it("builds deterministic temporary restore server names from run metadata", () => {
    expect(
      buildRestoreServerName({ GITHUB_RUN_ID: "42", GITHUB_RUN_ATTEMPT: "3" }),
    ).toBe("ea-pruebas-pg-restore-42-3");
    expect(() =>
      buildRestoreServerName({ GITHUB_RUN_ID: "abc", GITHUB_RUN_ATTEMPT: "1" }),
    ).toThrow("GitHub Actions run ID");
  });

  it("checks PostgreSQL backup retention, latest snapshot, Blob soft delete, and orphaned servers", async () => {
    const azure = mockAzure({
      servers: [
        { name: SOURCE_SERVER },
        { name: "ea-pruebas-pg-restore-12-1" },
      ],
    });
    const result = await runRestoreDrill("check", [], azure);
    expect(result).toMatchObject({
      sourceServer: SOURCE_SERVER,
      backupRetentionDays: 7,
      rpoMinutes: 15,
      blobSoftDeleteDays: 7,
      orphanedRestoreServers: ["ea-pruebas-pg-restore-12-1"],
    });
  });

  it("fails check when backup retention or Blob soft delete is below 7 days", async () => {
    await expect(
      runRestoreDrill("check", [], mockAzure({ backupRetentionDays: 3 })),
    ).rejects.toThrow("backupRetentionDays >= 7");

    await expect(
      runRestoreDrill(
        "check",
        [],
        mockAzure({ blobSoftDelete: { enabled: false, days: 0 } }),
      ),
    ).rejects.toThrow("Blob Storage soft delete");
  });

  it("reaps orphaned temporary servers, restores PITR, enforces TLS, and opens a single /32 rule only on the restored server", async () => {
    const azure = mockAzure({
      servers: [
        { name: SOURCE_SERVER },
        { name: "ea-pruebas-pg-restore-10-1" },
      ],
    });
    const result = await runRestoreDrill("restore", [RUNNER_IP], azure);

    expect(result).toMatchObject({
      sourceServer: SOURCE_SERVER,
      restoredServer: "ea-pruebas-pg-restore-99-1",
      restoredFqdn: "ea-pruebas-pg-restore-99-1.postgres.database.azure.com",
      restoreTime: "2026-12-02T17:45:00.000Z",
      rpoMinutes: 15,
      reapedOrphans: ["ea-pruebas-pg-restore-10-1"],
    });

    expect(azure.calls).toContainEqual([
      "postgres",
      "flexible-server",
      "delete",
      "--resource-group",
      "ea-pruebas",
      "--name",
      "ea-pruebas-pg-restore-10-1",
      "--yes",
    ]);
    expect(azure.calls).toContainEqual([
      "postgres",
      "flexible-server",
      "restore",
      "--resource-group",
      "ea-pruebas",
      "--name",
      "ea-pruebas-pg-restore-99-1",
      "--source-server",
      SOURCE_SERVER,
      "--restore-time",
      "2026-12-02T17:45:00.000Z",
    ]);
    expect(azure.calls).toContainEqual([
      "postgres",
      "flexible-server",
      "parameter",
      "set",
      "--resource-group",
      "ea-pruebas",
      "--server-name",
      "ea-pruebas-pg-restore-99-1",
      "--name",
      "require_secure_transport",
      "--value",
      "on",
    ]);
    expect(azure.calls).toContainEqual([
      "postgres",
      "flexible-server",
      "firewall-rule",
      "create",
      "--resource-group",
      "ea-pruebas",
      "--server-name",
      "ea-pruebas-pg-restore-99-1",
      "--name",
      "ea-temp-restore-99-1",
      "--start-ip-address",
      RUNNER_IP,
      "--end-ip-address",
      RUNNER_IP,
    ]);

    // Never mutates the live server's firewall or deletes the live server.
    const liveServerMutations = azure.calls.filter(
      (call) =>
        (call[2] === "firewall-rule" || call[2] === "delete") &&
        call.includes(SOURCE_SERVER),
    );
    expect(liveServerMutations).toEqual([]);
  });

  it("deletes the temporary restored server on cleanup and is idempotent if already absent", async () => {
    const present = mockAzure({
      servers: [
        { name: SOURCE_SERVER },
        { name: "ea-pruebas-pg-restore-99-1" },
      ],
    });
    expect(await runRestoreDrill("cleanup", [], present)).toEqual({
      deleted: true,
      server: "ea-pruebas-pg-restore-99-1",
    });

    const absent = mockAzure({ servers: [{ name: SOURCE_SERVER }] });
    expect(await runRestoreDrill("cleanup", [], absent)).toEqual({
      deleted: false,
      server: "ea-pruebas-pg-restore-99-1",
    });
  });

  it("refuses to delete the live server or any non-temporary server name", async () => {
    const azure = mockAzure();
    await expect(
      runRestoreDrill("cleanup", [SOURCE_SERVER], azure),
    ).rejects.toThrow("Refusing to delete server");
    await expect(
      runRestoreDrill("cleanup", ["ea-pruebas-pg-restore-manual"], azure),
    ).rejects.toThrow("Refusing to delete server");
    expect(azure.az).not.toHaveBeenCalled();
  });

  it.each(["0.0.0.0", "2001:db8::1", "203.0.113.42/32", ""])(
    "refuses unsafe or malformed runner IP (%s) before touching Azure",
    async (ip) => {
      const azure = mockAzure();
      await expect(runRestoreDrill("restore", [ip], azure)).rejects.toThrow(
        "Invalid runner IPv4",
      );
      expect(azure.az).not.toHaveBeenCalled();
    },
  );

  it("refuses to operate outside ea-pruebas or with a restore server as source", async () => {
    const prod = mockAzure();
    prod.env.RESOURCE_GROUP = "ea-production";
    await expect(runRestoreDrill("check", [], prod)).rejects.toThrow(
      "pruebas source PostgreSQL server",
    );

    const wrongSource = mockAzure();
    wrongSource.env.PG_SERVER = "ea-pruebas-pg-restore-1-1";
    await expect(runRestoreDrill("check", [], wrongSource)).rejects.toThrow(
      "pruebas source PostgreSQL server",
    );
    expect(prod.az).not.toHaveBeenCalled();
    expect(wrongSource.az).not.toHaveBeenCalled();
  });
});
