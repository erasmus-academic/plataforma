import { setTimeout as sleep } from "node:timers/promises";
import { getDb } from "@ea/db";
import { sql } from "drizzle-orm";
import { HostRateLimiter } from "./rate-limiter.ts";

/** A host lock shared by every worker connected to the same database. */
export class PostgresHostRateLimiter extends HostRateLimiter {
  constructor(
    private readonly intervals: ReadonlyMap<string, number>,
    private readonly signal?: AbortSignal,
  ) {
    super();
  }

  override async request<T>(
    host: string,
    minIntervalMs: number,
    send: () => Promise<T>,
  ): Promise<T> {
    const key = host.toLowerCase();
    const floor = this.intervals.get(key);
    if (floor === undefined) return super.request(key, minIntervalMs, send);

    this.signal?.throwIfAborted();
    const interval = Math.ceil(Math.max(floor, minIntervalMs));
    if (!Number.isSafeInteger(interval) || interval > 2_147_483_647) {
      throw new RangeError(
        "Host request interval exceeds the supported timer range",
      );
    }
    return getDb().transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '30s'`);
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`ea.sources.http:${key}`}, 0))`,
      );
      // Wait with the lock held, even for the first request of a new process.
      // The lock is released after headers arrive or the request fails.
      await sleep(interval, undefined, { signal: this.signal });
      return send();
    });
  }
}
