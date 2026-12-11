/** Default minimum spacing between consecutive requests to the same host. */
export const DEFAULT_MIN_INTERVAL_MS = 5_000;

type SleepFn = (ms: number) => Promise<void>;

const defaultSleep: SleepFn = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Per-host polite rate limiter. Concurrent callers targeting the same host are
 * serialized so spacing is never violated.
 */
export class HostRateLimiter {
  private readonly nextAllowedAt = new Map<string, number>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly now: () => number;
  private readonly sleep: SleepFn;

  constructor(options: { now?: () => number; sleep?: SleepFn } = {}) {
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? defaultSleep;
  }

  /**
   * Waits until `host` can receive the next request with at least
   * `minIntervalMs` spacing from the previous one. Returns milliseconds waited.
   */
  async waitForSlot(
    host: string,
    minIntervalMs: number = DEFAULT_MIN_INTERVAL_MS,
  ): Promise<number> {
    const key = host.toLowerCase();
    const previous = this.queues.get(key) ?? Promise.resolve();
    let waitedMs = 0;

    const current = previous.then(async () => {
      const now = this.now();
      const allowedAt = this.nextAllowedAt.get(key) ?? now;
      const delay = Math.max(0, allowedAt - now);
      if (delay > 0) {
        waitedMs = delay;
        await this.sleep(delay);
      }
      const afterWait = Math.max(this.now(), allowedAt);
      this.nextAllowedAt.set(key, afterWait + Math.max(0, minIntervalMs));
    });

    this.queues.set(
      key,
      current.catch(() => {}),
    );
    await current;
    return waitedMs;
  }

  async request<T>(
    host: string,
    minIntervalMs: number,
    send: () => Promise<T>,
  ) {
    await this.waitForSlot(host, minIntervalMs);
    return send();
  }

  reset(): void {
    this.nextAllowedAt.clear();
    this.queues.clear();
  }
}
