/** Append-only audit trail of relevant operations. No personal data. */
import type { Db, DbTransaction } from "@ea/db";
import { getDb } from "@ea/db";
import { desc, eq } from "drizzle-orm";
import {
  type AuditMetadata,
  assertSafeMetadata,
  assertSafeToken,
} from "./metadata.ts";
import { auditEvent } from "./schema.ts";

export const moduleInfo = { name: "audit", layer: "base" } as const;

export type { AuditMetadata } from "./metadata.ts";

export type AuditEventInput = {
  /** Null for system actions. */
  actorUserId?: string | null;
  /** Dotted verb, e.g. "membership.granted". */
  action: string;
  subjectType: string;
  subjectId: string;
  metadata?: AuditMetadata;
};

export type AuditEvent = {
  id: string;
  occurredAt: Date;
  actorUserId: string | null;
  action: string;
  subjectType: string;
  subjectId: string;
  metadata: AuditMetadata;
};

/**
 * Appends one event. Pass `tx` to make it atomic with the change it records.
 * This module exposes no way to update or delete events.
 */
export async function recordAuditEvent(
  event: AuditEventInput,
  tx?: Db | DbTransaction,
): Promise<void> {
  const metadata = event.metadata ?? {};
  assertSafeToken("action", event.action);
  assertSafeToken("subjectType", event.subjectType);
  assertSafeToken("subjectId", event.subjectId);
  if (event.actorUserId != null)
    assertSafeToken("actorUserId", event.actorUserId);
  assertSafeMetadata(metadata);
  await (tx ?? getDb()).insert(auditEvent).values({
    actorUserId: event.actorUserId ?? null,
    action: event.action,
    subjectType: event.subjectType,
    subjectId: event.subjectId,
    metadata,
  });
}

/** Read access for tests and the team back-office, newest first. */
export async function listAuditEvents(options: {
  subjectId?: string;
  limit: number;
}): Promise<AuditEvent[]> {
  const query = getDb().select().from(auditEvent);
  const filtered = options.subjectId
    ? query.where(eq(auditEvent.subjectId, options.subjectId))
    : query;
  const rows = await filtered
    .orderBy(desc(auditEvent.occurredAt))
    .limit(options.limit);
  return rows.map((row) => ({
    ...row,
    metadata: row.metadata as AuditMetadata,
  }));
}
