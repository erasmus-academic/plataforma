import { closeDb } from "@ea/db";
import { getAuth, loadUserActorByEmail } from "@ea/identity";
import { getHomeVisitSince, recordHomeVisit } from "@ea/mobility";
import { afterAll, describe, expect, it } from "vitest";
import {
  closeSql,
  newEmail,
  PASSWORD,
  sql,
  verificationTokenFor,
} from "./helpers.ts";

// «Desde tu última visita» (M6-08): two instants per student, keyed by the
// actor, with the visit rule applied atomically in the database.

afterAll(async () => {
  await closeDb();
  await closeSql();
});

async function student() {
  const email = newEmail();
  await getAuth().api.signUpEmail({
    body: { email, password: PASSWORD, name: "" },
  });
  await getAuth().api.verifyEmail({
    query: { token: verificationTokenFor(email) },
  });
  return loadUserActorByEmail(email);
}

// After sign-up, so the student membership is already active; whole seconds
// because PostgreSQL keeps microseconds and the comparisons are exact.
const BASE = Math.ceil(Date.now() / 1000) * 1000 + 60_000;
const at = (minutes: number) => new Date(BASE + minutes * 60_000);

async function rowsOf(userId: string) {
  const { rows } = await sql().query(
    "SELECT last_seen_at, since_at FROM mobility.home_visit WHERE user_id = $1",
    [userId],
  );
  return rows as { last_seen_at: Date; since_at: Date | null }[];
}

describe("home visit (M6-08)", () => {
  it("keeps one row per student with the end of the previous visit", async () => {
    const actor = await student();
    if (actor.kind !== "user") throw new Error("user");

    expect(await getHomeVisitSince(actor, at(0))).toEqual({
      ok: true,
      since: null,
    });
    await recordHomeVisit(actor, at(0));
    // Same visit: still nothing to compare against.
    expect(await getHomeVisitSince(actor, at(10))).toEqual({
      ok: true,
      since: null,
    });
    await recordHomeVisit(actor, at(10));
    // A day later the previous visit (ended at minute 10) is the reference,
    // before and after recording the new view, and while it lasts.
    expect(await getHomeVisitSince(actor, at(24 * 60))).toEqual({
      ok: true,
      since: at(10),
    });
    expect(await recordHomeVisit(actor, at(24 * 60))).toEqual({
      ok: true,
      lastSeenAt: at(24 * 60),
      since: at(10),
    });
    await recordHomeVisit(actor, at(24 * 60 + 5));
    expect(await getHomeVisitSince(actor, at(24 * 60 + 6))).toEqual({
      ok: true,
      since: at(10),
    });

    // Never a history: one row with two instants.
    expect(await rowsOf(actor.userId)).toEqual([
      { last_seen_at: at(24 * 60 + 5), since_at: at(10) },
    ]);
  });

  it("converges when the same student opens the home several times at once", async () => {
    const actor = await student();
    if (actor.kind !== "user") throw new Error("user");
    await recordHomeVisit(actor, at(0));
    const results = await Promise.all(
      [61, 62, 63, 64, 65].map((m) => recordHomeVisit(actor, at(m))),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await rowsOf(actor.userId)).toEqual([
      { last_seen_at: at(65), since_at: at(0) },
    ]);
  });

  it("only touches the actor's own row and refuses anyone else", async () => {
    const a = await student();
    const b = await student();
    if (a.kind !== "user" || b.kind !== "user") throw new Error("user");
    await recordHomeVisit(a, at(0));
    await recordHomeVisit(b, at(0));
    await recordHomeVisit(a, at(24 * 60));
    expect(await getHomeVisitSince(b, at(10))).toEqual({
      ok: true,
      since: null,
    });

    expect(await getHomeVisitSince({ kind: "visitor" }, at(0))).toEqual({
      ok: false,
      error: "unauthenticated",
    });
    expect(await recordHomeVisit({ kind: "visitor" }, at(0))).toEqual({
      ok: false,
      error: "unauthenticated",
    });
    // A signed-in user without the student membership cannot use it.
    const noStudent = { ...a, memberships: [] };
    expect(await recordHomeVisit(noStudent, at(0))).toEqual({
      ok: false,
      error: "forbidden",
    });
  });
});
