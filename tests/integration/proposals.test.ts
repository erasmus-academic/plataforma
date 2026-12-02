import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createCourseDraft,
  type FieldFragmentRefs,
  publishCourseEdition,
  resolveCourse,
} from "@ea/catalog";
import { closeDb } from "@ea/db";
import { fileKeyOf, localFileStore } from "@ea/files";
import type { ActiveMembership, Actor } from "@ea/identity";
import { saveEntry, saveRule } from "@ea/institutions";
import {
  containsForbiddenAcademicStatusTerm,
  deleteProposalDraft,
  exportProposalVersion,
  getProposalDraft,
  getProposalVersion,
  listProposalDrafts,
  listProposalVersions,
  saveProposalDraft,
  saveProposalVersion,
  saveStudentContext,
} from "@ea/mobility";
import {
  type ConnectorExtractionProfile,
  extractCapture,
  recordCaptureReview,
  registerSource,
} from "@ea/sources";
import { afterAll, describe, expect, it } from "vitest";
import { closeSql, sql } from "./helpers.ts";

const teamActor = "synthetic-proposal-setup-team";
const sourceMeta = {
  sourceUrl: "https://example.test/proposal-setup",
  sourceQuote: "Fuente académica ficticia para pruebas de propuesta.",
};

const guideProfile: ConnectorExtractionProfile = {
  profileId: "synthetic-proposal-guide",
  version: "1",
  format: "html",
  fields: {
    code: [{ labelPattern: /^Code$/ }],
    title: [{ selector: "h1" }],
    credits: [{ labelPattern: /^Credits$/ }],
    period: [{ labelPattern: /^Period$/ }],
    languages: [{ labelPattern: /^Language$/ }],
    contents: [{ selector: "#contents" }],
    learningOutcomes: [{ selector: "#outcomes" }],
  },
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

async function seedPublishedEdition(input: {
  institutionId: string;
  code: string;
  title: string;
  credits: string;
  contents: string;
  sourceUrl: string;
  capturedAt: Date;
  sourceId?: string;
}) {
  const courseRecord = await resolveCourse(
    {
      institutionId: input.institutionId,
      code: input.code,
      title: input.title,
    },
    teamActor,
  );
  const srcId =
    input.sourceId ??
    (
      await registerSource({
        institutionId: input.institutionId,
        url: input.sourceUrl,
        kind: "html",
        connector: guideProfile.profileId,
      })
    ).id;

  const htmlBytes = Buffer.from(
    `<h1>${input.title}</h1><p>Code: ${input.code}</p><p>Credits: ${input.credits}</p>` +
      `<p>Period: First term</p><p>Language: English</p>` +
      `<p id="contents">${input.contents}</p><p id="outcomes">Resultados verificables.</p>`,
  );
  const captureId = randomUUID();
  const fakeSha = fileKeyOf(htmlBytes);
  await sql().query(
    `INSERT INTO sources.capture
       (id, source_id, source_url, status, content_type, file_sha256, normalized_text_sha256, file_key, captured_at)
     VALUES ($1, $2, $3, 'downloaded', 'text/html', $4, $4, $5, $6)`,
    [
      captureId,
      srcId,
      input.sourceUrl,
      fakeSha,
      `captures/${fakeSha}`,
      input.capturedAt,
    ],
  );

  const extracted = await extractCapture({
    captureId,
    profile: guideProfile,
    files: {
      get: async () => htmlBytes,
      put: async () => {
        throw new Error("Unexpected write");
      },
      exists: async () => true,
    },
  });
  await recordCaptureReview({
    captureId,
    decision: "published",
    decidedBy: teamActor,
  });

  const fieldFragmentRefs: FieldFragmentRefs = {};
  for (const frag of extracted.fragments) {
    if (frag.field === "section") continue;
    const list = fieldFragmentRefs[frag.field];
    if (list) list.push(frag.id);
    else fieldFragmentRefs[frag.field] = [frag.id];
  }

  const draftEdition = await createCourseDraft(
    {
      courseId: courseRecord.id,
      academicYear: "2026-27",
      extractionId: extracted.extraction.id,
      fieldFragmentRefs,
      periodNormalized: "S1",
    },
    teamActor,
  );
  const published = await publishCourseEdition(draftEdition.id, teamActor);
  const contentsFragment = extracted.fragments.find(
    (f) => f.field === "contents",
  );
  if (!contentsFragment) throw new Error("Expected contents fragment");

  return {
    sourceId: srcId,
    courseId: courseRecord.id,
    edition: published.edition,
    contentsFragment,
  };
}

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("proposal draft, immutable version and PDF export services (I2-10)", () => {
  it("enforces optimistic draft conflict detection, idempotent versioning, snapshot immutability after source/edition/rule changes, exports/ isolation and PII-free auditing", async () => {
    const suffix = randomUUID().slice(0, 8);
    await mkdir(".tmp", { recursive: true });
    const tempFilesDir = await mkdtemp(
      resolve(".tmp", `proposal-export-${suffix}-`),
    );
    const files = localFileStore(tempFilesDir);

    try {
      const originId = await requireSavedId(
        saveEntry(
          "institution",
          null,
          {
            code: `PROP-ORIG-${suffix}`,
            name: "Universidad Origen Inicial España",
            country: "España",
            website: "https://orig-v1.example.test",
            ...sourceMeta,
            sourceUrl: "https://orig-v1.example.test/institucion",
            sourceQuote: "Institución pública de origen versión 1.",
          },
          teamActor,
        ),
      );
      const degreeId = await requireSavedId(
        saveEntry(
          "degree",
          null,
          {
            institutionId: originId,
            name: `Grado Ingeniería ${suffix}`,
            level: "Grado",
            ...sourceMeta,
          },
          teamActor,
        ),
      );
      const dest1Id = await requireSavedId(
        saveEntry(
          "institution",
          null,
          {
            code: `PROP-DEST1-${suffix}`,
            name: "Universidad Destino Uno",
            country: "Noruega",
            website: "https://dest1-v1.example.test",
            ...sourceMeta,
            sourceUrl: "https://dest1-v1.example.test/institucion",
            sourceQuote: "Catálogo público destino versión 1.",
          },
          teamActor,
        ),
      );
      const dest2Id = await requireSavedId(
        saveEntry(
          "institution",
          null,
          {
            code: `PROP-DEST2-${suffix}`,
            name: "Universidad Destino Dos",
            country: "Suecia",
            website: "https://dest2.example.test",
            ...sourceMeta,
          },
          teamActor,
        ),
      );

      // Seed published origin and destination editions + a published rule.
      const originEdV1 = await seedPublishedEdition({
        institutionId: originId,
        code: `ALG-${suffix}`,
        title: "Algoritmos y Diseño v1",
        credits: "4.35 ECTS",
        contents: "Contenidos originales v1 sobre grafos y optimización.",
        sourceUrl: `https://orig-v1.example.test/guia-${suffix}`,
        capturedAt: new Date("2026-09-01T08:00:00.000Z"),
      });
      const destEdV1 = await seedPublishedEdition({
        institutionId: dest1Id,
        code: `INF-${suffix}`,
        title: "Algorithms v1",
        credits: "6 ECTS",
        contents: "Original host syllabus v1 covering dynamic programming.",
        sourceUrl: `https://dest1-v1.example.test/guia-${suffix}`,
        capturedAt: new Date("2026-09-05T09:00:00.000Z"),
      });
      const ruleV1Id = await requireSavedId(
        saveRule(
          null,
          {
            institutionId: originId,
            type: "block_credits",
            params: { system: "ECTS", tolerance: "1" },
            validFrom: "2026-09-01",
            status: "published",
            sourceUrl: "https://orig-v1.example.test/normativa-v1",
            sourceQuote: "Excepción máxima de ±1 ECTS por bloque (versión 1).",
          },
          teamActor,
        ),
      );

      const userId = `synthetic-proposal-student-${suffix}`;
      const actor = makeActor(userId, [globalStudentMembership()]);
      const now = new Date("2026-10-15T10:00:00.000Z");

      // 1. Without context, creating a draft returns context_required.
      expect(
        await saveProposalDraft(
          actor,
          {
            destinationInstitutionId: dest1Id,
            period: "S1",
            title: "Borrador sin contexto",
          },
          { now },
        ),
      ).toEqual({ ok: false, error: "context_required" });

      // Create student context under originId.
      const ctxRes = await saveStudentContext(
        actor,
        {
          institutionId: originId,
          degreeId,
          period: "S1",
          languages: ["Inglés"],
          originCourseIds: [originEdV1.courseId],
        },
        {},
        now,
      );
      expect(ctxRes.ok).toBe(true);

      // 2. Rejects cross-institution edition mismatches (origin edition placed in destination side).
      expect(
        await saveProposalDraft(
          actor,
          {
            destinationInstitutionId: dest1Id,
            period: "S1",
            title: "Borrador con referencia cruzada",
            blocks: [
              {
                id: "b-bad",
                status: "sin_evaluar",
                originItems: [
                  {
                    editionId: destEdV1.edition.id,
                    code: "WRONG",
                    title: "Wrong side",
                    creditsValue: "6",
                    creditsSystem: "ECTS",
                    period: "S1",
                  },
                ],
                destinationItems: [
                  {
                    editionId: destEdV1.edition.id,
                    code: "INF",
                    title: "Algorithms v1",
                    creditsValue: "6",
                    creditsSystem: "ECTS",
                    period: "S1",
                  },
                ],
              },
            ],
          },
          { now },
        ),
      ).toEqual({ ok: false, error: "reference" });

      // 3. Create valid draft (revision 1).
      const secretDraftNote =
        "Nota privada de estudiante que no debe aparecer en audit.event";
      const analysisId = randomUUID();
      const createdDraftRes = await saveProposalDraft(
        actor,
        {
          destinationInstitutionId: dest1Id,
          academicYear: "2026-27",
          period: "S1",
          title: "Propuesta inicial de otoño — Destino Uno",
          blocks: [
            {
              id: "bloque-1",
              status: "recomendada",
              originItems: [
                {
                  editionId: originEdV1.edition.id,
                  code: `ALG-${suffix}`,
                  title: "Algoritmos y Diseño v1",
                  creditsValue: "4.35",
                  creditsSystem: "ECTS",
                  period: "S1",
                },
              ],
              destinationItems: [
                {
                  editionId: destEdV1.edition.id,
                  code: `INF-${suffix}`,
                  title: "Algorithms v1",
                  creditsValue: "6",
                  creditsSystem: "ECTS",
                  period: "S1",
                },
              ],
              analysisId,
              ruleIds: [ruleV1Id],
              citations: [
                {
                  fragmentId: destEdV1.contentsFragment.id,
                  quote: "Original host syllabus v1 covering dynamic programming.",
                  sourceUrl: `https://dest1-v1.example.test/guia-${suffix}`,
                  locator: "Sección Contenidos",
                },
              ],
              notes: secretDraftNote,
            },
          ],
          doubts: [
            {
              id: "duda-1",
              text: "¿Hay prácticas obligatorias presenciales en septiembre?",
              resolved: false,
              blockId: "bloque-1",
              sourceUrl: `https://dest1-v1.example.test/guia-${suffix}`,
            },
          ],
        },
        { now },
      );
      expect(createdDraftRes.ok).toBe(true);
      if (!createdDraftRes.ok) throw new Error(createdDraftRes.error);
      expect(createdDraftRes.created).toBe(true);
      expect(createdDraftRes.draft.revision).toBe(1);
      const draftId = createdDraftRes.draft.id;

      // 4. Optimistic concurrency conflict detection:
      // Updating with revision 1 succeeds -> revision becomes 2.
      const updatedRev2 = await saveProposalDraft(
        actor,
        {
          academicYear: "2026-27",
          period: "S1",
          title: "Propuesta revisada en ventana A",
          expectedRevision: 1,
          blocks: createdDraftRes.draft.blocks,
          doubts: createdDraftRes.draft.doubts,
        },
        { draftId, now: new Date("2026-10-15T10:05:00.000Z") },
      );
      expect(updatedRev2.ok).toBe(true);
      if (!updatedRev2.ok) throw new Error(updatedRev2.error);
      expect(updatedRev2.draft.revision).toBe(2);

      // Stale window B tries to save with expectedRevision: 1 -> conflict (currentRevision: 2) WITHOUT overwriting!
      const staleConflict = await saveProposalDraft(
        actor,
        {
          academicYear: "2026-27",
          period: "S1",
          title: "Sobrescritura obsoleta de ventana B",
          expectedRevision: 1,
          blocks: createdDraftRes.draft.blocks,
          doubts: createdDraftRes.draft.doubts,
        },
        { draftId, now: new Date("2026-10-15T10:06:00.000Z") },
      );
      expect(staleConflict).toEqual({
        ok: false,
        error: "conflict",
        currentRevision: 2,
      });

      // Missing expectedRevision on existing draft also triggers conflict.
      const missingRevConflict = await saveProposalDraft(
        actor,
        {
          destinationInstitutionId: dest1Id,
          academicYear: "2026-27",
          period: "S1",
          title: "Sin revision esperada",
          blocks: [],
          doubts: [],
        },
        { now: new Date("2026-10-15T10:07:00.000Z") },
      );
      expect(missingRevConflict).toEqual({
        ok: false,
        error: "conflict",
        currentRevision: 2,
      });

      // Confirm draft still holds window A's data untouched.
      const rereadDraft = await getProposalDraft(actor, draftId, now);
      expect(rereadDraft.ok).toBe(true);
      if (!rereadDraft.ok) throw new Error(rereadDraft.error);
      expect(rereadDraft.draft?.title).toBe("Propuesta revisada en ventana A");
      expect(rereadDraft.draft?.revision).toBe(2);

      // 5. Save immutable version with idempotencyKey.
      const saveTime = new Date("2026-10-15T11:00:00.000Z");
      const v1Res = await saveProposalVersion(
        actor,
        draftId,
        { idempotencyKey: `idem-${suffix}-v1` },
        saveTime,
      );
      expect(v1Res.ok).toBe(true);
      if (!v1Res.ok) throw new Error(v1Res.error);
      expect(v1Res.created).toBe(true);
      expect(v1Res.version.versionNumber).toBe(1);
      expect(v1Res.version.snapshot.originInstitution.name).toBe(
        "Universidad Origen Inicial España",
      );
      expect(v1Res.version.snapshot.editions).toHaveLength(2);
      expect(v1Res.version.snapshot.rules).toHaveLength(1);
      expect(v1Res.version.snapshot.fragments).toHaveLength(1);
      expect(v1Res.version.snapshot.analyses).toEqual([
        { analysisId, blockIds: ["bloque-1"] },
      ]);

      // Retry with same idempotencyKey and same draftId returns exact same version (created: false).
      const v1Replay = await saveProposalVersion(
        actor,
        draftId,
        { idempotencyKey: `idem-${suffix}-v1` },
        new Date("2026-10-15T11:01:00.000Z"),
      );
      expect(v1Replay.ok).toBe(true);
      if (!v1Replay.ok) throw new Error(v1Replay.error);
      expect(v1Replay.created).toBe(false);
      expect(v1Replay.version.id).toBe(v1Res.version.id);

      // Reusing the same idempotencyKey on a DIFFERENT draft returns conflict.
      const secondDraft = await saveProposalDraft(
        actor,
        {
          destinationInstitutionId: dest2Id,
          period: "S2",
          title: "Segundo borrador Destino Dos",
        },
        { now: saveTime },
      );
      expect(secondDraft.ok).toBe(true);
      if (!secondDraft.ok) throw new Error(secondDraft.error);
      expect(
        await saveProposalVersion(
          actor,
          secondDraft.draft.id,
          { idempotencyKey: `idem-${suffix}-v1` },
          saveTime,
        ),
      ).toEqual({ ok: false, error: "conflict" });

      // 6. IMMUTABILITY TEST: mutate institutions, supersede course edition, version rule, AND delete the draft!
      const updatedInst = await saveEntry(
        "institution",
        originId,
        {
          code: `PROP-ORIG-${suffix}`,
          name: "Universidad Origen RENOMBRADA v2",
          country: "España",
          website: "https://orig-v2.example.test",
          sourceUrl: "https://orig-v2.example.test/institucion",
          sourceQuote: "Institución pública de origen versión 2.",
        },
        teamActor,
      );
      expect(updatedInst.ok).toBe(true);

      // Supersede origin course edition with different credits (7.5 ECTS instead of 4.35).
      await seedPublishedEdition({
        institutionId: originId,
        code: `ALG-${suffix}`,
        title: "Algoritmos y Diseño v2 CAMBIADA",
        credits: "7.5 ECTS",
        contents: "Contenidos modificados v2.",
        sourceUrl: `https://orig-v1.example.test/guia-${suffix}`,
        sourceId: originEdV1.sourceId,
        capturedAt: new Date("2026-10-20T08:00:00.000Z"),
      });

      // Create successor version of the rule with different quote and params.
      const ruleV2 = await saveRule(
        ruleV1Id,
        {
          type: "block_credits",
          params: { system: "ECTS", tolerance: "2" },
          validFrom: "2026-10-20",
          status: "published",
          sourceUrl: "https://orig-v2.example.test/normativa-v2",
          sourceQuote: "Nueva norma v2 con ±2 ECTS.",
        },
        teamActor,
      );
      expect(ruleV2.ok).toBe(true);

      // Delete the originating draft completely!
      const deletedDraft = await deleteProposalDraft(actor, draftId, saveTime);
      expect(deletedDraft).toEqual({ ok: true, deleted: true, id: draftId });

      // Re-reading the saved version MUST return the exact original frozen snapshot!
      const frozenRead = await getProposalVersion(
        actor,
        v1Res.version.id,
        new Date("2026-11-01T10:00:00.000Z"),
      );
      expect(frozenRead.ok).toBe(true);
      if (!frozenRead.ok) throw new Error(frozenRead.error);
      expect(frozenRead.version?.snapshot).toEqual(v1Res.version.snapshot);
      expect(frozenRead.version?.snapshot.originInstitution.name).toBe(
        "Universidad Origen Inicial España",
      );
      expect(
        frozenRead.version?.snapshot.blocks[0]?.originItems[0]?.creditsValue,
      ).toBe("4.35");
      expect(frozenRead.version?.snapshot.rules[0]?.sourceQuote).toBe(
        "Excepción máxima de ±1 ECTS por bloque (versión 1).",
      );

      // 7. Export PDF from the frozen version: stored under `exports/` (never `captures/`),
      // deterministic, contains old frozen values, NO OFICIAL mark, and zero forbidden terms.
      const export1 = await exportProposalVersion(actor, v1Res.version.id, {
        files,
        now: new Date("2026-11-01T10:05:00.000Z"),
      });
      expect(export1.ok).toBe(true);
      if (!export1.ok) throw new Error(export1.error);
      expect(export1.created).toBe(true);
      expect(export1.exportRecord.format).toBe("pdf");
      expect(export1.exportRecord.fileKey).toMatch(/^exports\/[0-9a-f]{64}$/);
      expect(export1.exportRecord.fileKey.startsWith("captures/")).toBe(false);
      expect(await files.exists(export1.exportRecord.fileKey)).toBe(true);

      const pdfLatin1 = Buffer.from(export1.bytes).toString("latin1");
      expect(pdfLatin1.startsWith("%PDF-1.4\n")).toBe(true);
      expect(pdfLatin1.endsWith("%%EOF\n")).toBe(true);
      expect(pdfLatin1).toContain("NO OFICIAL");
      expect(pdfLatin1).toContain(
        "Esto es una recomendación. Decide tu universidad.",
      );
      expect(pdfLatin1).toContain("Universidad Origen Inicial España");
      expect(pdfLatin1).not.toContain("RENOMBRADA v2");
      expect(pdfLatin1).toContain("4.35 ECTS");
      expect(pdfLatin1).not.toContain("7.5 ECTS");
      expect(pdfLatin1).toContain("Excepción máxima de ±1 ECTS por bloque");
      expect(pdfLatin1).not.toContain("Nueva norma v2");
      expect(pdfLatin1).toContain("¿Hay prácticas obligatorias presenciales");
      expect(containsForbiddenAcademicStatusTerm(pdfLatin1)).toBe(false);

      // Exporting the same version again is idempotent and returns identical bytes & record.
      const export2 = await exportProposalVersion(actor, v1Res.version.id, {
        files,
        now: new Date("2026-11-01T10:06:00.000Z"),
      });
      expect(export2.ok).toBe(true);
      if (!export2.ok) throw new Error(export2.error);
      expect(export2.created).toBe(false);
      expect(export2.exportRecord.id).toBe(export1.exportRecord.id);
      expect(export2.bytes).toEqual(export1.bytes);

      // List drafts & versions returns expected items.
      const remainingDrafts = await listProposalDrafts(actor, {}, now);
      expect(remainingDrafts.ok).toBe(true);
      if (remainingDrafts.ok) {
        expect(remainingDrafts.drafts.map((d) => d.id)).toEqual([
          secondDraft.draft.id,
        ]);
      }
      const versionsList = await listProposalVersions(
        actor,
        { destinationInstitutionId: dest1Id },
        now,
      );
      expect(versionsList.ok).toBe(true);
      if (versionsList.ok) {
        expect(versionsList.versions.map((v) => v.id)).toEqual([
          v1Res.version.id,
        ]);
      }

      // 8. Verify audit events exist with opaque IDs only (zero notes, titles or PII).
      const { rows: auditRows } = await sql().query<{
        action: string;
        subject_type: string;
        subject_id: string;
        metadata: Record<string, unknown> | null;
      }>(
        `SELECT action, subject_type, subject_id, metadata
         FROM audit.event
         WHERE actor_user_id = $1 AND action LIKE 'mobility.proposal%'
         ORDER BY occurred_at ASC`,
        [userId],
      );
      expect(auditRows.map((r) => r.action)).toEqual([
        "mobility.proposal_draft_created",
        "mobility.proposal_draft_updated",
        "mobility.proposal_version_created",
        "mobility.proposal_draft_created",
        "mobility.proposal_draft_deleted",
        "mobility.proposal_exported",
      ]);
      const serializedAudit = JSON.stringify(auditRows);
      expect(serializedAudit).not.toContain(secretDraftNote);
      expect(serializedAudit).not.toContain("Propuesta revisada");
    } finally {
      await rm(tempFilesDir, { recursive: true, force: true });
    }
  });
});
