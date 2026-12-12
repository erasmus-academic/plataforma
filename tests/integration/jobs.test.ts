import { setTimeout as sleep } from "node:timers/promises";
import {
  closeJobs,
  defineJob,
  drain,
  enqueue,
  getJobInfo,
  handleJob,
  systemPing,
  UnsafeJobPayloadError,
} from "@ea/jobs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { getBoss } from "../../packages/base/jobs/src/queue.ts";
import { closeSql, sql } from "./helpers.ts";

const byId = z.object({ id: z.string() });

afterAll(async () => {
  await closeJobs();
  await closeSql();
});

/** Waits until a job that is waiting for a retry is due again. */
async function waitUntilDue(startAfter: Date): Promise<void> {
  const ms = startAfter.getTime() - Date.now();
  if (ms > 0) await sleep(ms + 200);
}

describe("jobs queue", () => {
  it("keeps all identifier checks while sharing a singleton between guarded and ordinary jobs", async () => {
    const job = defineJob(
      "test.guarded",
      z.object({ id: z.string().nullable(), guard: z.string().optional() }),
      {},
      "id",
    );
    await expect(enqueue(job, { id: null })).rejects.toThrow("singleton");
    await expect(
      enqueue(job, { id: "one", guard: "unsafe value" }),
    ).rejects.toThrow(UnsafeJobPayloadError);
    expect(await enqueue(job, { id: "one" })).toMatchObject({ enqueued: true });
    expect(await enqueue(job, { id: "one", guard: "first" })).toEqual({
      enqueued: false,
      reason: "duplicate",
    });
    expect(await enqueue(job, { id: "two", guard: "second" })).toMatchObject({
      enqueued: true,
    });
    expect(await enqueue(job, { id: "two", guard: "other" })).toEqual({
      enqueued: false,
      reason: "duplicate",
    });
    const received: unknown[] = [];
    await drain([
      handleJob(job, async (data) => {
        received.push(data);
      }),
    ]);
    expect(received).toHaveLength(2);
    expect(received).toEqual(
      expect.arrayContaining([{ id: "one" }, { id: "two", guard: "second" }]),
    );
  });

  it("supervises and removes retained jobs as ea_app without errors", async () => {
    const job = defineJob("test.maintenance", byId);
    const queued = await enqueue(job, { id: "expired" });
    if (!queued.enqueued) throw new Error("not queued");
    await sql().query(
      "UPDATE jobs.job SET keep_until = now() - interval '1 day' WHERE id = $1 AND name = $2",
      [queued.jobId, job.name],
    );

    const boss = await getBoss();
    const { rows } = await boss.getDb().executeSql("SELECT current_user");
    expect(rows).toEqual([{ current_user: "ea_app" }]);

    const logError = vi.spyOn(console, "error");
    try {
      await boss.supervise(job.name);
      expect(logError).not.toHaveBeenCalled();
      expect(await getJobInfo(job, queued.jobId)).toBeNull();
    } finally {
      logError.mockRestore();
    }
  });

  it("logs a queue error code without logging the message", async () => {
    const boss = await getBoss();
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      boss.emit(
        "error",
        Object.assign(new Error("student@example.test"), { code: "42501" }),
      );
      expect(logError.mock.calls).toEqual([
        ["pg-boss error", { code: "42501", type: "Error" }],
      ]);
    } finally {
      logError.mockRestore();
    }
  });

  it("runs a queued system.ping and records it as done", async () => {
    const seen: string[] = [];
    const queued = await enqueue(systemPing, { token: "ping-1" });
    expect(queued.enqueued).toBe(true);
    if (!queued.enqueued) return;

    const result = await drain([
      handleJob(systemPing, async (payload) => {
        seen.push(payload.token);
      }),
    ]);

    expect(result).toEqual({ completed: 1, failed: 0 });
    expect(seen).toEqual(["ping-1"]);
    const info = await getJobInfo(systemPing, queued.jobId);
    expect(info?.status).toBe("done");
    expect(info?.completedOn).toBeInstanceOf(Date);
  });

  it("does not queue the same payload twice while it is pending", async () => {
    const job = defineJob("test.dedupe", byId);
    const first = await enqueue(job, { id: "a1" });
    const second = await enqueue(job, { id: "a1" });
    const other = await enqueue(job, { id: "a2" });

    expect(first.enqueued).toBe(true);
    expect(second).toEqual({ enqueued: false, reason: "duplicate" });
    expect(other.enqueued).toBe(true);
  });

  it("runs each job once, and accepts the same payload again once done", async () => {
    const job = defineJob("test.once", byId);
    let runs = 0;
    const handler = handleJob(job, async () => {
      runs += 1;
    });

    await enqueue(job, { id: "b1" });
    expect(await drain([handler])).toEqual({ completed: 1, failed: 0 });
    // A second drain finds nothing: a finished job is never run again.
    expect(await drain([handler])).toEqual({ completed: 0, failed: 0 });
    expect(runs).toBe(1);

    const again = await enqueue(job, { id: "b1" });
    expect(again.enqueued).toBe(true);
    expect(await drain([handler])).toEqual({ completed: 1, failed: 0 });
    expect(runs).toBe(2);
  });

  it("retries a failing job with a growing delay and then fails for good", async () => {
    const job = defineJob("test.flaky", byId, {
      retryLimit: 2,
      retryDelaySeconds: 1,
      retryDelayMaxSeconds: 30,
    });
    const handler = handleJob(job, async () => {
      throw new TypeError("boom");
    });
    const queued = await enqueue(job, { id: "c1" });
    if (!queued.enqueued) throw new Error("not queued");

    // Attempt 1 fails: the job waits 1–2 s before the next attempt.
    const t1 = Date.now();
    expect(await drain([handler])).toEqual({ completed: 0, failed: 1 });
    const afterFirst = await getJobInfo(job, queued.jobId);
    expect(afterFirst?.status).toBe("retrying");
    const delay1 = (afterFirst?.startAfter.getTime() ?? 0) - t1;
    expect(delay1).toBeGreaterThanOrEqual(900);
    expect(delay1).toBeLessThanOrEqual(2_500);
    // Not due yet: a drain now leaves it alone.
    expect(await drain([handler])).toEqual({ completed: 0, failed: 0 });

    // Attempt 2 fails: the delay grows to 2–4 s.
    await waitUntilDue(afterFirst?.startAfter ?? new Date());
    const t2 = Date.now();
    expect(await drain([handler])).toEqual({ completed: 0, failed: 1 });
    const afterSecond = await getJobInfo(job, queued.jobId);
    expect(afterSecond?.status).toBe("retrying");
    const delay2 = (afterSecond?.startAfter.getTime() ?? 0) - t2;
    expect(delay2).toBeGreaterThanOrEqual(1_900);
    expect(delay2).toBeLessThanOrEqual(4_500);

    // Attempt 3 is the last one allowed (retryLimit 2): failed for good.
    await waitUntilDue(afterSecond?.startAfter ?? new Date());
    expect(await drain([handler])).toEqual({ completed: 0, failed: 1 });
    expect((await getJobInfo(job, queued.jobId))?.status).toBe("failed");
  });

  it("refuses payloads that are not identifiers and queues nothing", async () => {
    const job = defineJob("test.unsafe", z.object({ owner: z.string() }));
    await expect(
      enqueue(job, { owner: "student@example.test" }),
    ).rejects.toThrow(UnsafeJobPayloadError);
    let runs = 0;
    const handler = handleJob(job, async () => {
      runs += 1;
    });
    expect(await drain([handler])).toEqual({ completed: 0, failed: 0 });
    expect(runs).toBe(0);
  });

  it("stops between jobs when asked to", async () => {
    const job = defineJob("test.abort", byId);
    await enqueue(job, { id: "d1" });
    await enqueue(job, { id: "d2" });
    const controller = new AbortController();
    const handler = handleJob(job, async () => {
      controller.abort();
    });
    const result = await drain([handler], { signal: controller.signal });
    expect(result).toEqual({ completed: 1, failed: 0 });
    // The second job is still waiting for the next run.
    expect(await drain([handler])).toEqual({ completed: 1, failed: 0 });
  });
});
