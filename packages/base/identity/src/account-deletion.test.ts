import { afterEach, describe, expect, it } from "vitest";
import {
  registerAccountDeletionCleanup,
  runAccountDeletionCleanups,
} from "./account-deletion.ts";

const unregister: Array<() => void> = [];

afterEach(() => {
  for (const remove of unregister.splice(0)) remove();
});

function register(
  name: string,
  cleanup: Parameters<typeof registerAccountDeletionCleanup>[1],
) {
  unregister.push(registerAccountDeletionCleanup(name, cleanup));
}

describe("account deletion cleanup registry (S-07)", () => {
  it("runs every registered cleanup with the opaque user id, in registration order", async () => {
    const calls: string[] = [];
    register("first", async (userId) => {
      calls.push(`first:${userId}`);
    });
    register("second", async (userId) => {
      calls.push(`second:${userId}`);
    });

    await runAccountDeletionCleanups("user-1");

    expect(calls).toEqual(["first:user-1", "second:user-1"]);
  });

  it("does nothing when no cleanup is registered", async () => {
    await expect(runAccountDeletionCleanups("user-1")).resolves.toBeUndefined();
  });

  it("replaces a cleanup registered again under the same name", async () => {
    const calls: string[] = [];
    register("same", async () => {
      calls.push("old");
    });
    register("same", async () => {
      calls.push("new");
    });

    await runAccountDeletionCleanups("user-1");

    expect(calls).toEqual(["new"]);
  });

  it("stops at the first failure and propagates it so the deletion aborts", async () => {
    const calls: string[] = [];
    register("failing", async () => {
      calls.push("failing");
      throw new Error("boom");
    });
    register("later", async () => {
      calls.push("later");
    });

    await expect(runAccountDeletionCleanups("user-1")).rejects.toThrow("boom");
    expect(calls).toEqual(["failing"]);
  });

  it("removes only its own registration when unregistering", async () => {
    const calls: string[] = [];
    const remove = registerAccountDeletionCleanup("temp", async () => {
      calls.push("old");
    });
    register("temp", async () => {
      calls.push("new");
    });

    remove(); // stale handle: the replacement must survive
    await runAccountDeletionCleanups("user-1");

    expect(calls).toEqual(["new"]);
  });

  it("rejects an empty name", () => {
    expect(() => registerAccountDeletionCleanup("  ", async () => {})).toThrow(
      "non-empty name",
    );
  });
});
