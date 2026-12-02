import { randomUUID } from "node:crypto";
import { closeDb } from "@ea/db";
import type { ActiveMembership, Actor } from "@ea/identity";
import {
  saveAgreement,
  saveCall,
  saveEntry,
  saveOffer,
  saveProgramme,
} from "@ea/institutions";
import {
  addDestinationInterest,
  clearDestinationInterests,
  getDestinationInterest,
  listDestinationInterests,
  removeDestinationInterest,
  saveStudentContext,
  updateDestinationInterest,
} from "@ea/mobility";
import { afterAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

const teamActor = "synthetic-dest-setup-team";
const source = {
  sourceUrl: "https://example.test/dest-setup",
  sourceQuote: "Fuente académica ficticia para pruebas de destinos en estudio.",
};

async function requireSavedId(
  promise: Promise<{ ok: true; id: string } | { ok: false; error: string }>,
): Promise<string> {
  const res = await promise;
  if (!res.ok) throw new Error(res.error);
  return res.id;
}

function makeActor(
  userId: string,
  memberships: ActiveMembership[],
  mfaEnabled = false,
): Actor {
  return { kind: "user", userId, mfaEnabled, memberships };
}

function globalStudentMembership(
  overrides: Partial<ActiveMembership> = {},
): ActiveMembership {
  return {
    role: "student",
    scopeType: "global",
    scopeId: null,
    validFrom: new Date("2025-01-01T00:00:00Z"),
    validUntil: null,
    revokedAt: null,
    ...overrides,
  };
}

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("destination interest service in PostgreSQL (I3-03)", () => {
  it("enforces context_required, offer coherence, uniqueness, priority ordering, self-deletion, membership states and PII-free auditing", async () => {
    const suffix = randomUUID().slice(0, 8);
    const originA = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `DEST-ORIG-A-${suffix}`,
          name: "Universidad Origen A",
          country: "España",
          website: "https://orig-a.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const degreeA = await requireSavedId(
      saveEntry(
        "degree",
        null,
        {
          institutionId: originA,
          name: `Grado A ${suffix}`,
          level: "Grado",
          ...source,
        },
        teamActor,
      ),
    );

    const originB = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `DEST-ORIG-B-${suffix}`,
          name: "Universidad Origen B",
          country: "España",
          website: "https://orig-b.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const degreeB = await requireSavedId(
      saveEntry(
        "degree",
        null,
        {
          institutionId: originB,
          name: `Grado B ${suffix}`,
          level: "Grado",
          ...source,
        },
        teamActor,
      ),
    );

    const dest1 = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `DEST-HOST-1-${suffix}`,
          name: "Universidad Destino 1",
          country: "Noruega",
          website: "https://dest1.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const dest2 = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `DEST-HOST-2-${suffix}`,
          name: "Universidad Destino 2",
          country: "Polonia",
          website: "https://dest2.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const dest3 = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `DEST-HOST-3-${suffix}`,
          name: "Universidad Destino 3",
          country: "Alemania",
          website: "https://dest3.example.test",
          ...source,
        },
        teamActor,
      ),
    );

    const programmeId = await requireSavedId(
      saveProgramme(
        null,
        {
          code: `DEST-PROG-${suffix}`,
          name: "Programa Movilidad Ficticio",
          ...source,
        },
        teamActor,
      ),
    );
    const callA = await requireSavedId(
      saveCall(
        null,
        {
          programmeId,
          institutionId: originA,
          academicYear: "2026-27",
          title: "Convocatoria A 2026-27",
          deadlines: [],
          ...source,
        },
        teamActor,
      ),
    );
    const callB = await requireSavedId(
      saveCall(
        null,
        {
          programmeId,
          institutionId: originB,
          academicYear: "2026-27",
          title: "Convocatoria B 2026-27",
          deadlines: [],
          ...source,
        },
        teamActor,
      ),
    );

    const agrA1 = await requireSavedId(
      saveAgreement(
        null,
        {
          programmeId,
          originInstitutionId: originA,
          destinationInstitutionId: dest1,
          validFrom: "2026-09-01",
          ...source,
        },
        teamActor,
      ),
    );
    const agrA2 = await requireSavedId(
      saveAgreement(
        null,
        {
          programmeId,
          originInstitutionId: originA,
          destinationInstitutionId: dest2,
          validFrom: "2026-09-01",
          ...source,
        },
        teamActor,
      ),
    );
    const agrB1 = await requireSavedId(
      saveAgreement(
        null,
        {
          programmeId,
          originInstitutionId: originB,
          destinationInstitutionId: dest1,
          validFrom: "2026-09-01",
          ...source,
        },
        teamActor,
      ),
    );

    const offerA1 = await requireSavedId(
      saveOffer(
        null,
        {
          callId: callA,
          agreementId: agrA1,
          degreeId: degreeA,
          places: 3,
          months: "5",
          languages: ["Inglés"],
          ...source,
        },
        teamActor,
      ),
    );
    const offerA2 = await requireSavedId(
      saveOffer(
        null,
        {
          callId: callA,
          agreementId: agrA2,
          degreeId: degreeA,
          places: 2,
          months: "5",
          languages: ["Inglés"],
          ...source,
        },
        teamActor,
      ),
    );
    const offerB1 = await requireSavedId(
      saveOffer(
        null,
        {
          callId: callB,
          agreementId: agrB1,
          degreeId: degreeB,
          places: 2,
          months: "5",
          languages: ["Inglés"],
          ...source,
        },
        teamActor,
      ),
    );

    const userId = `synthetic-student-svc-${suffix}`;
    const actor = makeActor(userId, [globalStudentMembership()]);
    const now = new Date("2026-10-01T10:00:00Z");

    // 1. Before creating a student context, listing is empty and adding returns `context_required`.
    expect(await listDestinationInterests(actor, {}, now)).toEqual({
      ok: true,
      interests: [],
    });
    expect(
      await addDestinationInterest(
        actor,
        { destinationInstitutionId: dest1 },
        now,
      ),
    ).toEqual({ ok: false, error: "context_required" });

    // 2. Create student context under originA.
    const ctxRes = await saveStudentContext(
      actor,
      {
        institutionId: originA,
        degreeId: degreeA,
        period: "S1",
        languages: ["Inglés"],
        originCourseIds: [],
      },
      {},
      now,
    );
    expect(ctxRes.ok).toBe(true);

    // 3. Rejects self-destination, missing institution, mismatched destination offer, and mismatched origin offer.
    expect(
      await addDestinationInterest(
        actor,
        { destinationInstitutionId: originA },
        now,
      ),
    ).toEqual({ ok: false, error: "reference" });
    expect(
      await addDestinationInterest(
        actor,
        { destinationInstitutionId: randomUUID() },
        now,
      ),
    ).toEqual({ ok: false, error: "reference" });
    expect(
      await addDestinationInterest(
        actor,
        { destinationInstitutionId: dest1, offerId: offerA2 },
        now,
      ),
    ).toEqual({ ok: false, error: "reference" });
    expect(
      await addDestinationInterest(
        actor,
        { destinationInstitutionId: dest1, offerId: offerB1 },
        now,
      ),
    ).toEqual({ ok: false, error: "reference" });

    // 4. Add three destinations: dest2 (priority 2), dest3 (no priority), dest1 (priority 1 + offerA1).
    const secretNote = "Nota privada con detalle personal que no va a auditoria";
    const added2 = await addDestinationInterest(
      actor,
      {
        destinationInstitutionId: dest2,
        priority: 2,
        notes: "Segunda opción",
      },
      new Date("2026-10-01T10:01:00Z"),
    );
    expect(added2.ok).toBe(true);
    if (!added2.ok) throw new Error(added2.error);

    const added3 = await addDestinationInterest(
      actor,
      { destinationInstitutionId: dest3 },
      new Date("2026-10-01T10:02:00Z"),
    );
    expect(added3.ok).toBe(true);
    if (!added3.ok) throw new Error(added3.error);

    const added1 = await addDestinationInterest(
      actor,
      {
        destinationInstitutionId: dest1,
        offerId: offerA1,
        priority: 1,
        notes: secretNote,
      },
      new Date("2026-10-01T10:03:00Z"),
    );
    expect(added1.ok).toBe(true);
    if (!added1.ok) throw new Error(added1.error);
    expect(added1.interest.originInstitutionId).toBe(originA);
    expect(added1.interest.offerId).toBe(offerA1);

    // 5. Duplicate destination returns `conflict` (one entry per destination, no dossier per destination).
    expect(
      await addDestinationInterest(
        actor,
        { destinationInstitutionId: dest1, priority: 3 },
        now,
      ),
    ).toEqual({ ok: false, error: "conflict" });

    // 6. List is ordered by priority ASC (1, 2, null).
    const listRes = await listDestinationInterests(actor, {}, now);
    expect(listRes.ok).toBe(true);
    if (!listRes.ok) throw new Error(listRes.error);
    expect(listRes.interests.map((i) => i.destinationInstitutionId)).toEqual([
      dest1,
      dest2,
      dest3,
    ]);

    // 7. Get single entry and missing entry.
    const getRes = await getDestinationInterest(actor, added1.interest.id, now);
    expect(getRes).toEqual({ ok: true, interest: added1.interest });
    expect(await getDestinationInterest(actor, randomUUID(), now)).toEqual({
      ok: true,
      interest: null,
    });

    // 8. Partial update preserves untouched fields, validates offer coherence, and clears nullable fields.
    expect(
      await updateDestinationInterest(
        actor,
        added1.interest.id,
        { offerId: offerA2 },
        now,
      ),
    ).toEqual({ ok: false, error: "reference" });

    const updated1 = await updateDestinationInterest(
      actor,
      added1.interest.id,
      { priority: 5 },
      new Date("2026-10-01T10:05:00Z"),
    );
    expect(updated1.ok).toBe(true);
    if (!updated1.ok) throw new Error(updated1.error);
    expect(updated1.interest.priority).toBe(5);
    expect(updated1.interest.offerId).toBe(offerA1);
    expect(updated1.interest.notes).toBe(secretNote);

    const clearedFields = await updateDestinationInterest(
      actor,
      added1.interest.id,
      { offerId: null, notes: "" },
      new Date("2026-10-01T10:06:00Z"),
    );
    expect(clearedFields.ok).toBe(true);
    if (!clearedFields.ok) throw new Error(clearedFields.error);
    expect(clearedFields.interest.offerId).toBeNull();
    expect(clearedFields.interest.notes).toBeNull();
    expect(clearedFields.interest.priority).toBe(5);

    // 9. Membership lifecycle & institution-scope negative checks directly against stored rows.
    const expiredActor = makeActor(userId, [
      globalStudentMembership({ validUntil: new Date("2026-09-30T00:00:00Z") }),
    ]);
    const revokedActor = makeActor(userId, [
      globalStudentMembership({ revokedAt: new Date("2026-09-30T00:00:00Z") }),
    ]);
    const futureActor = makeActor(userId, [
      globalStudentMembership({ validFrom: new Date("2026-11-01T00:00:00Z") }),
    ]);
    const wrongInstActor = makeActor(userId, [
      {
        role: "student",
        scopeType: "institution",
        scopeId: originB,
        validFrom: new Date("2025-01-01T00:00:00Z"),
        validUntil: null,
        revokedAt: null,
      },
    ]);

    for (const deniedActor of [
      expiredActor,
      revokedActor,
      futureActor,
      wrongInstActor,
    ]) {
      expect(await listDestinationInterests(deniedActor, {}, now)).toEqual({
        ok: false,
        error: "forbidden",
      });
      expect(
        await getDestinationInterest(deniedActor, added1.interest.id, now),
      ).toEqual({ ok: false, error: "forbidden" });
      expect(
        await updateDestinationInterest(
          deniedActor,
          added1.interest.id,
          { priority: 1 },
          now,
        ),
      ).toEqual({ ok: false, error: "forbidden" });
      expect(
        await removeDestinationInterest(deniedActor, added1.interest.id, now),
      ).toEqual({ ok: false, error: "forbidden" });
      expect(await clearDestinationInterests(deniedActor, {}, now)).toEqual({
        ok: false,
        error: "forbidden",
      });
    }

    // 10. Remove one entry, then clear remaining entries.
    expect(
      await removeDestinationInterest(actor, added2.interest.id, now),
    ).toEqual({ ok: true, deleted: true, id: added2.interest.id });

    const cleared = await clearDestinationInterests(actor, {}, now);
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) throw new Error(cleared.error);
    expect(cleared.deletedCount).toBe(2);
    expect(cleared.ids.sort()).toEqual(
      [added1.interest.id, added3.interest.id].sort(),
    );

    expect(await listDestinationInterests(actor, {}, now)).toEqual({
      ok: true,
      interests: [],
    });

    // 11. Audit trail stores only opaque identifiers — zero notes or PII.
    const { rows: auditRows } = await sql().query<{
      action: string;
      subject_type: string;
      subject_id: string;
      actor_user_id: string;
      metadata: string;
    }>(
      "SELECT action, subject_type, subject_id, actor_user_id, metadata::text AS metadata FROM audit.event WHERE subject_id = $1 ORDER BY occurred_at",
      [added1.interest.id],
    );
    expect(auditRows).toEqual([
      {
        action: "mobility.destination_added",
        subject_type: "destination_interest",
        subject_id: added1.interest.id,
        actor_user_id: userId,
        metadata: "{}",
      },
      {
        action: "mobility.destination_updated",
        subject_type: "destination_interest",
        subject_id: added1.interest.id,
        actor_user_id: userId,
        metadata: "{}",
      },
      {
        action: "mobility.destination_updated",
        subject_type: "destination_interest",
        subject_id: added1.interest.id,
        actor_user_id: userId,
        metadata: "{}",
      },
      {
        action: "mobility.destination_removed",
        subject_type: "destination_interest",
        subject_id: added1.interest.id,
        actor_user_id: userId,
        metadata: "{}",
      },
    ]);
    expect(JSON.stringify(auditRows)).not.toContain(secretNote);
  });
});
