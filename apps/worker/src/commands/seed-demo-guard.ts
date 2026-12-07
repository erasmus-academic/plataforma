/**
 * The demo seed (M6-03b) only ever writes to a database on this machine: it
 * refuses production and any DATABASE_URL whose host is not local, so it can
 * never touch the cloud test environment or real data.
 */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type SeedGuardResult = { ok: true } | { ok: false; reason: string };

export function checkSeedEnvironment(
  env: Record<string, string | undefined>,
): SeedGuardResult {
  if (env.NODE_ENV === "production") return { ok: false, reason: "production" };
  const url = env.DATABASE_URL;
  if (!url) return { ok: false, reason: "missing_database_url" };
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return { ok: false, reason: "invalid_database_url" };
  }
  if (!LOCAL_HOSTS.has(host)) return { ok: false, reason: "remote_database" };
  return { ok: true };
}

/** Calendar date `days` after `isoDate` (YYYY-MM-DD), in UTC arithmetic. */
export function addDays(isoDate: string, days: number): string {
  const time = Date.parse(`${isoDate}T00:00:00Z`) + days * 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}
