import { closeDb } from "@ea/db";
import {
  listAgreements,
  listCalls,
  listOffers,
  listProgrammes,
  saveAgreement,
  saveCall,
  saveEntry,
  saveOffer,
  saveProgramme,
} from "@ea/institutions";
import { afterAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

const actor = "synthetic-offer-team-id";
const src = {
  sourceUrl: "https://example.test/convocatoria-2026-27",
  sourceQuote: "Oferta pública ficticia de plazas 2026-27.",
};
const srcUpdated = {
  sourceUrl: "https://example.test/convocatoria-2026-27-rev2",
  sourceQuote: "Actualización pública ficticia de plazas 2026-27.",
};

async function requireOk(
  promise: Promise<{ ok: true; id: string } | { ok: false; error: string }>,
): Promise<string> {
  const res = await promise;
  expect(res).toMatchObject({ ok: true });
  if (!res.ok) throw new Error(res.error);
  return res.id;
}

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("mobility offer model in PostgreSQL (I3-01)", () => {
  it("creates, updates, queries and audits programme, call, agreement and offer as ea_app", async () => {
    const originInstId = await requireOk(
      saveEntry(
        "institution",
        null,
        {
          code: "OFFER-ORIG",
          name: "Universidad Origen Ficticia",
          country: "España",
          website: "https://origin.example.test",
          ...src,
        },
        actor,
      ),
    );
    const originCentreId = await requireOk(
      saveEntry(
        "centre",
        null,
        {
          institutionId: originInstId,
          name: "Escuela Origen Ficticia",
          ...src,
        },
        actor,
      ),
    );
    const originDegreeId = await requireOk(
      saveEntry(
        "degree",
        null,
        {
          institutionId: originInstId,
          centreId: originCentreId,
          name: "Grado Ficticio en Ingeniería",
          level: "Grado",
          ...src,
        },
        actor,
      ),
    );
    const destInstId = await requireOk(
      saveEntry(
        "institution",
        null,
        {
          code: "OFFER-DEST",
          name: "Universidad Destino Ficticia",
          country: "Noruega",
          website: "https://dest.example.test",
          erasmusCode: "N DEST01",
          ...src,
        },
        actor,
      ),
    );
    const destCentreId = await requireOk(
      saveEntry(
        "centre",
        null,
        {
          institutionId: destInstId,
          name: "Facultad Informática Destino Ficticia",
          ...src,
        },
        actor,
      ),
    );

    // 1. Programme
    const programmeId = await requireOk(
      saveProgramme(
        null,
        {
          code: "TEST-KA131",
          name: "Programa Europeo Ficticio",
          description: "Movilidad académica en Europa.",
          ...src,
        },
        actor,
      ),
    );
    expect(
      await saveProgramme(
        null,
        { code: "TEST-KA131", name: "Duplicado", ...src },
        actor,
      ),
    ).toEqual({ ok: false, error: "conflict" });

    await requireOk(
      saveProgramme(
        programmeId,
        {
          code: "TEST-KA131",
          name: "Programa Europeo Ficticio Revisado",
          description: "Actualizado.",
          ...srcUpdated,
        },
        actor,
      ),
    );
    expect(await listProgrammes()).toContainEqual(
      expect.objectContaining({
        id: programmeId,
        code: "TEST-KA131",
        name: "Programa Europeo Ficticio Revisado",
      }),
    );

    // 2. Call (programme x institution x academicYear + deadlines with sources)
    const callId = await requireOk(
      saveCall(
        null,
        {
          programmeId,
          institutionId: originInstId,
          academicYear: "2026-27",
          title: "Convocatoria Movilidad 2026-27",
          applicationOpensAt: "2026-12-01",
          applicationClosesAt: "2026-12-17",
          deadlines: [
            {
              key: "application",
              label: "Plazo de solicitud",
              startsAt: "2026-12-01",
              endsAt: "2026-12-17",
              ...src,
            },
            {
              key: "la-s1",
              label: "Entrega Learning Agreement S1",
              startsAt: null,
              endsAt: "2026-07-10",
              ...src,
            },
          ],
          ...src,
        },
        actor,
      ),
    );
    // Duplicate (programme, institution, academicYear) rejected with conflict.
    expect(
      await saveCall(
        null,
        {
          programmeId,
          institutionId: originInstId,
          academicYear: "2026-27",
          title: "Duplicada",
          ...src,
        },
        actor,
      ),
    ).toEqual({ ok: false, error: "conflict" });

    const calls = await listCalls({
      institutionId: originInstId,
      academicYear: "2026-27",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.deadlines).toHaveLength(2);

    // 3. Agreement
    const agreementId = await requireOk(
      saveAgreement(
        null,
        {
          programmeId,
          originInstitutionId: originInstId,
          originCentreId,
          destinationInstitutionId: destInstId,
          destinationCentreId: destCentreId,
          code: "CONV-001",
          iscedCode: "0610",
          validFrom: "2026-09-01",
          validUntil: "2028-08-31",
          ...src,
        },
        actor,
      ),
    );
    // Centre belonging to wrong institution fails composite FK -> "reference".
    expect(
      await saveAgreement(
        null,
        {
          programmeId,
          originInstitutionId: originInstId,
          originCentreId: destCentreId,
          destinationInstitutionId: destInstId,
          validFrom: "2026-09-01",
          ...src,
        },
        actor,
      ),
    ).toEqual({ ok: false, error: "reference" });

    expect(
      await listAgreements({
        originInstitutionId: originInstId,
        destinationInstitutionId: destInstId,
      }),
    ).toHaveLength(1);

    // 4. Offer
    const offerId = await requireOk(
      saveOffer(
        null,
        {
          callId,
          agreementId,
          degreeId: originDegreeId,
          places: 2,
          months: "5.5",
          level: "Grado",
          languages: ["Inglés", "Noruego"],
          languageRequirement: "B2 inglés",
          notes: "Sin requisitos adicionales.",
          ...src,
        },
        actor,
      ),
    );
    await requireOk(
      saveOffer(
        offerId,
        {
          callId,
          agreementId,
          degreeId: originDegreeId,
          places: 3,
          months: "9",
          level: "Grado",
          languages: ["Inglés"],
          languageRequirement: "B2 inglés",
          ...srcUpdated,
        },
        actor,
      ),
    );

    const offers = await listOffers({
      degreeId: originDegreeId,
      academicYear: "2026-27",
    });
    expect(offers).toEqual([
      expect.objectContaining({
        id: offerId,
        callId,
        agreementId,
        degreeId: originDegreeId,
        programmeCode: "TEST-KA131",
        academicYear: "2026-27",
        destinationInstitutionCode: "OFFER-DEST",
        destinationCentreName: "Facultad Informática Destino Ficticia",
        places: 3,
        months: "9.00",
        level: "Grado",
        languages: ["Inglés"],
        languageRequirement: "B2 inglés",
        sourceUrl: srcUpdated.sourceUrl,
      }),
    ]);

    // Audit trail covers all 4 subject types with opaque IDs only.
    const { rows: audits } = await sql().query(
      "SELECT action, subject_type, subject_id, actor_user_id FROM audit.event WHERE subject_id = ANY($1) ORDER BY subject_type, action",
      [[programmeId, callId, agreementId, offerId]],
    );
    expect(audits).toEqual(
      expect.arrayContaining([
        {
          action: "institutions.created",
          subject_type: "programme",
          subject_id: programmeId,
          actor_user_id: actor,
        },
        {
          action: "institutions.updated",
          subject_type: "programme",
          subject_id: programmeId,
          actor_user_id: actor,
        },
        {
          action: "institutions.created",
          subject_type: "call",
          subject_id: callId,
          actor_user_id: actor,
        },
        {
          action: "institutions.created",
          subject_type: "agreement",
          subject_id: agreementId,
          actor_user_id: actor,
        },
        {
          action: "institutions.created",
          subject_type: "offer",
          subject_id: offerId,
          actor_user_id: actor,
        },
        {
          action: "institutions.updated",
          subject_type: "offer",
          subject_id: offerId,
          actor_user_id: actor,
        },
      ]),
    );
  });

  it("enforces cross-table relational integrity in PostgreSQL (mismatched programme or origin institution rejected)", async () => {
    const instA = await requireOk(
      saveEntry(
        "institution",
        null,
        {
          code: "OFFER-A",
          name: "Institución A",
          country: "España",
          website: "https://a.example.test",
          ...src,
        },
        actor,
      ),
    );
    const instB = await requireOk(
      saveEntry(
        "institution",
        null,
        {
          code: "OFFER-B",
          name: "Institución B",
          country: "Alemania",
          website: "https://b.example.test",
          ...src,
        },
        actor,
      ),
    );
    const degreeA = await requireOk(
      saveEntry(
        "degree",
        null,
        { institutionId: instA, name: "Grado A", level: "Grado", ...src },
        actor,
      ),
    );
    const degreeB = await requireOk(
      saveEntry(
        "degree",
        null,
        { institutionId: instB, name: "Grado B", level: "Grado", ...src },
        actor,
      ),
    );
    const prog1 = await requireOk(
      saveProgramme(
        null,
        { code: "PROG-1", name: "Programa 1", ...src },
        actor,
      ),
    );
    const prog2 = await requireOk(
      saveProgramme(
        null,
        { code: "PROG-2", name: "Programa 2", ...src },
        actor,
      ),
    );
    const callAProg1 = await requireOk(
      saveCall(
        null,
        {
          programmeId: prog1,
          institutionId: instA,
          academicYear: "2026-27",
          title: "Convocatoria A Prog 1",
          ...src,
        },
        actor,
      ),
    );
    const agreementAProg1 = await requireOk(
      saveAgreement(
        null,
        {
          programmeId: prog1,
          originInstitutionId: instA,
          destinationInstitutionId: instB,
          validFrom: "2026-09-01",
          ...src,
        },
        actor,
      ),
    );
    const agreementAProg2 = await requireOk(
      saveAgreement(
        null,
        {
          programmeId: prog2,
          originInstitutionId: instA,
          destinationInstitutionId: instB,
          validFrom: "2026-09-01",
          ...src,
        },
        actor,
      ),
    );

    // Mismatched programme between call (prog1) and agreement (prog2) -> rejected by composite FK.
    expect(
      await saveOffer(
        null,
        {
          callId: callAProg1,
          agreementId: agreementAProg2,
          degreeId: degreeA,
          places: 1,
          ...src,
        },
        actor,
      ),
    ).toEqual({ ok: false, error: "reference" });

    // Mismatched origin institution between call (instA) and degree (instB) -> rejected by composite FK.
    expect(
      await saveOffer(
        null,
        {
          callId: callAProg1,
          agreementId: agreementAProg1,
          degreeId: degreeB,
          places: 1,
          ...src,
        },
        actor,
      ),
    ).toEqual({ ok: false, error: "reference" });
  });
});
