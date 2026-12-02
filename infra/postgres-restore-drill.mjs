import { execFileSync } from "node:child_process";
import { isIPv4 } from "node:net";

export const RPO_MAX_HOURS = 24;
export const SNAPSHOT_MAX_AGE_HOURS = 30;
export const MIN_BACKUP_RETENTION_DAYS = 7;
export const MIN_BLOB_SOFT_DELETE_DAYS = 7;
export const DEFAULT_RESTORE_OFFSET_MINUTES = 15;
export const RESTORE_SERVER_PREFIX = "ea-pruebas-pg-restore-";
export const RESTORE_SERVER_PATTERN = /^ea-pruebas-pg-restore-\d+-\d+$/;

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const SOURCE_SERVER_PREFIX = "ea-pruebas-pg-";
const STORAGE_ACCOUNT_PREFIX = "eapruebasst";
const ARM_BACKUPS_API_VERSION = "2024-08-01";
const ARM_SERVER_ID_PATTERN =
  /^\/subscriptions\/[0-9a-f-]+\/resourceGroups\/ea-pruebas\/providers\/Microsoft\.DBforPostgreSQL\/flexibleServers\/(ea-pruebas-pg-[a-z0-9-]+)$/i;

function runAzure(args) {
  const result = execFileSync(
    "az",
    [...args, "--only-show-errors", "-o", "json"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    },
  ).trim();
  return result ? JSON.parse(result) : null;
}

function isAllowedIp(ip) {
  return typeof ip === "string" && isIPv4(ip) && ip !== "0.0.0.0";
}

function parseTimestamp(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing or invalid ${label} timestamp`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid ${label} timestamp: ${value}`);
  }
  return date;
}

function assertPruebasEnvironment(env) {
  const resourceGroup = env.RESOURCE_GROUP;
  const server = env.PG_SERVER;
  if (
    resourceGroup !== "ea-pruebas" ||
    typeof server !== "string" ||
    !server.startsWith(SOURCE_SERVER_PREFIX) ||
    RESTORE_SERVER_PATTERN.test(server)
  ) {
    throw new Error("Expected the pruebas source PostgreSQL server");
  }
  return { resourceGroup, sourceServer: server };
}

export function buildRestoreServerName(env = process.env) {
  const runId = env.GITHUB_RUN_ID ?? "";
  const attempt = env.GITHUB_RUN_ATTEMPT ?? "";
  if (!/^\d+$/.test(runId) || !/^\d+$/.test(attempt)) {
    throw new Error("Expected a GitHub Actions run ID and attempt");
  }
  return `${RESTORE_SERVER_PREFIX}${runId}-${attempt}`;
}

export function resolveRestoreTime({
  now,
  earliestRestoreDate,
  latestBackupTime,
  targetRestoreTime,
  rpoMaxHours = RPO_MAX_HOURS,
  snapshotMaxAgeHours = SNAPSHOT_MAX_AGE_HOURS,
}) {
  const currentTime = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(currentTime.getTime())) {
    throw new Error("Invalid current timestamp");
  }
  const earliest = parseTimestamp(earliestRestoreDate, "earliestRestoreDate");
  if (earliest.getTime() >= currentTime.getTime()) {
    throw new Error(
      `earliestRestoreDate (${earliest.toISOString()}) is not in the past`,
    );
  }

  let latestBackupIso = null;
  let backupAgeMinutes = null;
  if (latestBackupTime !== undefined && latestBackupTime !== null) {
    const latest = parseTimestamp(latestBackupTime, "latestBackupTime");
    const ageMs = currentTime.getTime() - latest.getTime();
    if (ageMs < 0) {
      throw new Error(
        `Latest completed backup (${latest.toISOString()}) is in the future`,
      );
    }
    if (ageMs > snapshotMaxAgeHours * MS_PER_HOUR) {
      throw new Error(
        `Latest completed backup (${latest.toISOString()}) is older than ${snapshotMaxAgeHours}h`,
      );
    }
    latestBackupIso = latest.toISOString();
    backupAgeMinutes = Math.round(ageMs / MS_PER_MINUTE);
  }

  let chosen;
  if (targetRestoreTime) {
    chosen = parseTimestamp(targetRestoreTime, "targetRestoreTime");
    if (chosen.getTime() < earliest.getTime()) {
      throw new Error(
        `Requested restore time (${chosen.toISOString()}) precedes earliestRestoreDate (${earliest.toISOString()})`,
      );
    }
    if (chosen.getTime() > currentTime.getTime()) {
      throw new Error(
        `Requested restore time (${chosen.toISOString()}) is in the future`,
      );
    }
  } else {
    const defaultTarget = new Date(
      currentTime.getTime() - DEFAULT_RESTORE_OFFSET_MINUTES * MS_PER_MINUTE,
    );
    chosen =
      defaultTarget.getTime() < earliest.getTime() ? earliest : defaultTarget;
  }

  const rpoMs = currentTime.getTime() - chosen.getTime();
  if (rpoMs > rpoMaxHours * MS_PER_HOUR) {
    throw new Error(
      `Restore point (${chosen.toISOString()}) exceeds the ${rpoMaxHours}h RPO`,
    );
  }

  return {
    restoreTimeIso: chosen.toISOString(),
    rpoMinutes: Math.round(rpoMs / MS_PER_MINUTE),
    earliestRestoreDateIso: earliest.toISOString(),
    latestBackupTimeIso: latestBackupIso,
    backupAgeMinutes,
  };
}

function readBackupProperties(serverInfo) {
  const backup = serverInfo?.backup ?? serverInfo?.properties?.backup ?? null;
  const retentionDays = backup?.backupRetentionDays;
  const earliestRestoreDate = backup?.earliestRestoreDate;
  if (
    typeof retentionDays !== "number" ||
    retentionDays < MIN_BACKUP_RETENTION_DAYS
  ) {
    throw new Error(
      `Expected PostgreSQL backupRetentionDays >= ${MIN_BACKUP_RETENTION_DAYS} (got ${String(retentionDays)})`,
    );
  }
  return {
    backupRetentionDays: retentionDays,
    earliestRestoreDate,
    geoRedundantBackup: backup?.geoRedundantBackup ?? "Unknown",
  };
}

function findLatestCompletedBackup(response) {
  const backups = Array.isArray(response) ? response : response?.value;
  if (!Array.isArray(backups) || backups.length === 0) {
    throw new Error("No completed PostgreSQL backups found for source server");
  }
  let latest = null;
  for (const item of backups) {
    const raw = item?.completedTime ?? item?.properties?.completedTime;
    if (typeof raw !== "string" || !raw.trim()) continue;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) continue;
    if (!latest || parsed.getTime() > latest.getTime()) {
      latest = parsed;
    }
  }
  if (!latest) {
    throw new Error(
      "Could not determine a valid completedTime from PostgreSQL backups",
    );
  }
  return latest.toISOString();
}

function listTemporaryRestoreServers(az, resourceGroup, sourceServer) {
  const servers =
    az([
      "postgres",
      "flexible-server",
      "list",
      "--resource-group",
      resourceGroup,
    ]) ?? [];
  return servers
    .map((entry) => entry?.name)
    .filter(
      (name) =>
        typeof name === "string" &&
        name !== sourceServer &&
        RESTORE_SERVER_PATTERN.test(name),
    );
}

function inspectSourceBackupPosture({
  az,
  resourceGroup,
  sourceServer,
  storageAccount,
  targetRestoreTime,
  now,
}) {
  const serverInfo = az([
    "postgres",
    "flexible-server",
    "show",
    "--resource-group",
    resourceGroup,
    "--name",
    sourceServer,
  ]);
  if (!serverInfo) {
    throw new Error(`Could not inspect PostgreSQL server ${sourceServer}`);
  }
  const { backupRetentionDays, earliestRestoreDate, geoRedundantBackup } =
    readBackupProperties(serverInfo);

  const serverId = serverInfo.id;
  const serverIdMatch =
    typeof serverId === "string" ? ARM_SERVER_ID_PATTERN.exec(serverId) : null;
  if (
    !serverIdMatch ||
    serverIdMatch[1].toLowerCase() !== sourceServer.toLowerCase()
  ) {
    throw new Error(
      `Unexpected Azure resource ID for PostgreSQL server ${sourceServer}`,
    );
  }
  const backups = az([
    "rest",
    "--method",
    "get",
    "--url",
    `https://management.azure.com${serverId}/backups?api-version=${ARM_BACKUPS_API_VERSION}`,
  ]);
  const latestBackupTime = findLatestCompletedBackup(backups);
  const window = resolveRestoreTime({
    now: now(),
    earliestRestoreDate,
    latestBackupTime,
    targetRestoreTime,
  });

  let blobSoftDeleteDays = null;
  if (storageAccount) {
    if (!storageAccount.startsWith(STORAGE_ACCOUNT_PREFIX)) {
      throw new Error("Expected the pruebas storage account");
    }
    const blobProps = az([
      "storage",
      "account",
      "blob-service-properties",
      "show",
      "--resource-group",
      resourceGroup,
      "--account-name",
      storageAccount,
    ]);
    const policy = blobProps?.deleteRetentionPolicy;
    if (
      policy?.enabled !== true ||
      typeof policy?.days !== "number" ||
      policy.days < MIN_BLOB_SOFT_DELETE_DAYS
    ) {
      throw new Error(
        `Expected Blob Storage soft delete enabled with >= ${MIN_BLOB_SOFT_DELETE_DAYS} days`,
      );
    }
    blobSoftDeleteDays = policy.days;
  }

  return {
    sourceServer,
    state: serverInfo.state ?? serverInfo.properties?.state ?? "Unknown",
    adminLogin:
      serverInfo.administratorLogin ??
      serverInfo.properties?.administratorLogin ??
      "eaadmin",
    backupRetentionDays,
    geoRedundantBackup,
    earliestRestoreDate: window.earliestRestoreDateIso,
    latestBackupTime: window.latestBackupTimeIso,
    backupAgeMinutes: window.backupAgeMinutes,
    restoreTime: window.restoreTimeIso,
    rpoMinutes: window.rpoMinutes,
    blobSoftDeleteDays,
  };
}

function deleteTemporaryServer(az, resourceGroup, sourceServer, targetServer) {
  if (
    typeof targetServer !== "string" ||
    !RESTORE_SERVER_PATTERN.test(targetServer) ||
    targetServer === sourceServer
  ) {
    throw new Error(
      `Refusing to delete server outside temporary restore naming pattern: ${String(targetServer)}`,
    );
  }
  az([
    "postgres",
    "flexible-server",
    "delete",
    "--resource-group",
    resourceGroup,
    "--name",
    targetServer,
    "--yes",
  ]);
}

export async function runRestoreDrill(
  command,
  args = [],
  { env = process.env, az = runAzure, now = () => new Date() } = {},
) {
  const { resourceGroup, sourceServer } = assertPruebasEnvironment(env);

  if (command === "check") {
    const [targetRestoreTime] = args;
    const posture = inspectSourceBackupPosture({
      az,
      resourceGroup,
      sourceServer,
      storageAccount: env.STORAGE_ACCOUNT,
      targetRestoreTime,
      now,
    });
    const orphanedRestoreServers = listTemporaryRestoreServers(
      az,
      resourceGroup,
      sourceServer,
    );
    return {
      ...posture,
      orphanedRestoreServers,
    };
  }

  if (command === "reap") {
    const orphans = listTemporaryRestoreServers(
      az,
      resourceGroup,
      sourceServer,
    );
    for (const orphan of orphans) {
      deleteTemporaryServer(az, resourceGroup, sourceServer, orphan);
    }
    return { deletedServers: orphans };
  }

  if (command === "restore") {
    const [runnerIp, targetRestoreTime] = args;
    if (!isAllowedIp(runnerIp)) {
      throw new Error("Invalid runner IPv4 address");
    }
    const restoredServer = buildRestoreServerName(env);
    if (
      !RESTORE_SERVER_PATTERN.test(restoredServer) ||
      restoredServer === sourceServer
    ) {
      throw new Error("Invalid temporary restore server name");
    }

    const posture = inspectSourceBackupPosture({
      az,
      resourceGroup,
      sourceServer,
      storageAccount: env.STORAGE_ACCOUNT,
      targetRestoreTime,
      now,
    });

    const orphans = listTemporaryRestoreServers(
      az,
      resourceGroup,
      sourceServer,
    );
    for (const orphan of orphans) {
      deleteTemporaryServer(az, resourceGroup, sourceServer, orphan);
    }

    const restored = az([
      "postgres",
      "flexible-server",
      "restore",
      "--resource-group",
      resourceGroup,
      "--name",
      restoredServer,
      "--source-server",
      sourceServer,
      "--restore-time",
      posture.restoreTime,
    ]);

    // Azure does not copy custom server parameters or firewall rules on restore.
    az([
      "postgres",
      "flexible-server",
      "parameter",
      "set",
      "--resource-group",
      resourceGroup,
      "--server-name",
      restoredServer,
      "--name",
      "require_secure_transport",
      "--value",
      "on",
    ]);

    const firewallRuleName = `ea-temp-restore-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`;
    az([
      "postgres",
      "flexible-server",
      "firewall-rule",
      "create",
      "--resource-group",
      resourceGroup,
      "--server-name",
      restoredServer,
      "--name",
      firewallRuleName,
      "--start-ip-address",
      runnerIp,
      "--end-ip-address",
      runnerIp,
    ]);

    const restoredInfo =
      restored?.fullyQualifiedDomainName ||
      restored?.properties?.fullyQualifiedDomainName
        ? restored
        : az([
            "postgres",
            "flexible-server",
            "show",
            "--resource-group",
            resourceGroup,
            "--name",
            restoredServer,
          ]);
    const restoredFqdn =
      restoredInfo?.fullyQualifiedDomainName ??
      restoredInfo?.properties?.fullyQualifiedDomainName;
    if (typeof restoredFqdn !== "string" || !restoredFqdn) {
      throw new Error(
        `Could not determine FQDN of restored server ${restoredServer}`,
      );
    }

    return {
      sourceServer,
      restoredServer,
      restoredFqdn,
      adminLogin: posture.adminLogin,
      restoreTime: posture.restoreTime,
      rpoMinutes: posture.rpoMinutes,
      backupRetentionDays: posture.backupRetentionDays,
      latestBackupTime: posture.latestBackupTime,
      backupAgeMinutes: posture.backupAgeMinutes,
      blobSoftDeleteDays: posture.blobSoftDeleteDays,
      firewallRuleName,
      reapedOrphans: orphans,
    };
  }

  if (command === "cleanup") {
    const targetServer = args[0] || buildRestoreServerName(env);
    if (
      !RESTORE_SERVER_PATTERN.test(targetServer) ||
      targetServer === sourceServer
    ) {
      throw new Error(
        `Refusing to delete server outside temporary restore naming pattern: ${String(targetServer)}`,
      );
    }
    const existing = listTemporaryRestoreServers(
      az,
      resourceGroup,
      sourceServer,
    );
    if (!existing.includes(targetServer)) {
      return { deleted: false, server: targetServer };
    }
    deleteTemporaryServer(az, resourceGroup, sourceServer, targetServer);
    return { deleted: true, server: targetServer };
  }

  throw new Error(
    "Expected check [restoreTime], reap, restore <IPv4> [restoreTime], or cleanup [serverName]",
  );
}

if (import.meta.main) {
  const [, , command, ...args] = process.argv;
  const result = await runRestoreDrill(command, args);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
