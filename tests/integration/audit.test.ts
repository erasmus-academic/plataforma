import { randomUUID } from "node:crypto";
import { listAuditEvents, recordAuditEvent } from "@ea/audit";
import { closeDb } from "@ea/db";
import { afterAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("database-enforced append-only audit trail (S-15 / ADR-019)", () => {
  it("allows inserting and reading events while rejecting UPDATE, DELETE and TRUNCATE at the database level", async () => {
    const subjectId = randomUUID();
    await recordAuditEvent({
      actorUserId: null,
      action: "audit.protection_check",
      subjectType: "check",
      subjectId,
      metadata: { check: true },
    });

    const events = await listAuditEvents({ subjectId, limit: 5 });
    expect(events).toHaveLength(1);
    const eventId = events[0]?.id;
    expect(eventId).toBeDefined();

    // UPDATE is rejected by the database trigger.
    await expect(
      sql().query("UPDATE audit.event SET action = 'tampered' WHERE id = $1", [
        eventId,
      ]),
    ).rejects.toMatchObject({ code: "42501" });

    // DELETE is rejected by the database trigger.
    await expect(
      sql().query("DELETE FROM audit.event WHERE id = $1", [eventId]),
    ).rejects.toMatchObject({ code: "42501" });

    // TRUNCATE is rejected by the database trigger.
    await expect(sql().query("TRUNCATE audit.event")).rejects.toMatchObject({
      code: "42501",
    });

    // Even 0-row UPDATE/DELETE statements are blocked (FOR EACH STATEMENT).
    await expect(
      sql().query("UPDATE audit.event SET action = 'tampered' WHERE false"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      sql().query("DELETE FROM audit.event WHERE false"),
    ).rejects.toMatchObject({ code: "42501" });

    // The recorded event remains intact.
    const after = await listAuditEvents({ subjectId, limit: 5 });
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      id: eventId,
      action: "audit.protection_check",
      subjectType: "check",
      subjectId,
    });
  });
});
