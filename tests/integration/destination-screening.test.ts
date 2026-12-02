import { createHash, randomUUID } from "node:crypto";
import {
  createCourseDraft,
  type FieldFragmentRefs,
  type Period,
  publishCourseEdition,
  resolveCourse,
} from "@ea/catalog";
import { closeDb } from "@ea/db";
import type { DestinationScreeningReport } from "@ea/engine";
import { getAuth, grantTeamRole } from "@ea/identity";
import {
  saveAgreement,
  saveCall,
  saveEntry,
  saveOffer,
  saveProgramme,
  saveRule,
} from "@ea/institutions";
import {
  type ConnectorExtractionProfile,
  extractCapture,
  recordCaptureReview,
  registerSource,
} from "@ea/sources";
import { afterAll, describe, expect, it } from "vitest";
import { PUT as putContextRoute } from "../../apps/web/src/app/api/estudiante/contexto/route.ts";
import { GET as getScreeningRoute } from "../../apps/web/src/app/api/estudiante/cribado/route.ts";
import {
  closeSql,
  cookieHeaders,
  newEmail,
  PASSWORD,
  sql,
  verificationTokenFor,
} from "./helpers.ts";

const teamActor = "synthetic-screening-team";
const source = {
  sourceUrl: "https://screening.example.test/fuente-publica",
  sourceQuote: "Fuente académica ficticia para pruebas de cribado I3-04.",
};
const FORBIDDEN_ACADEMIC_WORDS =
  /aprobad|convalidad|reconocid|convalidaci|reconocimiento|aprobaci/i;

const profile: ConnectorExtractionProfile = {
  profileId: "synthetic-screening-guide",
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
  if (!res.ok) throw new Error(`Save failed: ${res.error}`);
  return res.id;
}

async function signUpVerified(email = newEmail()) {
  const { user } = await getAuth().api.signUpEmail({
    body: { email, password: PASSWORD, name: "" },
  });
  await getAuth().api.verifyEmail({
    query: { token: verificationTokenFor(email) },
  });
  return { email, userId: user.id };
}

async function signInHeaders(email: string): Promise<Headers> {
  const { headers } = await getAuth().api.signInEmail({
    body: { email, password: PASSWORD },
    returnHeaders: true,
  });
  return cookieHeaders(headers);
}

function makeRequest(
  path: string,
  method: "GET" | "PUT",
  headers?: Headers,
  body?: unknown,
): Request {
  const reqHeaders = new Headers(headers);
  if (body !== undefined) {
    reqHeaders.set("content-type", "application/json");
  }
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function seedDestinationCourse(params: {
  institutionId: string;
  code: string;
  title: string;
  academicYear: string;
  credits: string;
  periodLabel: string;
  periodNormalized: Period;
  languageLabel: string;
  contents?: string;
  outcomes?: string;
  publish?: boolean;
}) {
  const course = await resolveCourse(
    {
      institutionId: params.institutionId,
      code: params.code,
      title: params.title,
    },
    teamActor,
  );
  const srcRecord = await registerSource({
    institutionId: params.institutionId,
    url: `https://screening.example.test/guides/${course.id}/${randomUUID()}`,
    kind: "html",
    connector: profile.profileId,
  });

  const parts = [
    `<h1>${params.title}</h1>`,
    `<p>Code: ${params.code}</p>`,
    `<p>Credits: ${params.credits}</p>`,
    params.periodLabel ? `<p>Period: ${params.periodLabel}</p>` : "",
    params.languageLabel ? `<p>Language: ${params.languageLabel}</p>` : "",
    params.contents ? `<p id="contents">${params.contents}</p>` : "",
    params.outcomes ? `<p id="outcomes">${params.outcomes}</p>` : "",
  ];
  const bytes = Buffer.from(parts.join("\n"));
  const captureId = randomUUID();
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  await sql().query(
    `INSERT INTO sources.capture (id, source_id, source_url, status, content_type, file_key, captured_at)
     VALUES ($1, $2, $3, 'downloaded', 'text/html', $4, now())`,
    [captureId, srcRecord.id, srcRecord.url, `captures/${sha256}`],
  );

  const extracted = await extractCapture({
    captureId,
    profile,
    files: {
      get: async () => bytes,
      put: async () => {
        throw new Error("Unexpected file write");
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
  for (const fragment of extracted.fragments) {
    if (fragment.field === "section") continue;
    const ids = fieldFragmentRefs[fragment.field];
    if (ids) ids.push(fragment.id);
    else fieldFragmentRefs[fragment.field] = [fragment.id];
  }

  const draft = await createCourseDraft(
    {
      courseId: course.id,
      academicYear: params.academicYear,
      extractionId: extracted.extraction.id,
      fieldFragmentRefs,
      periodNormalized: params.periodNormalized,
    },
    teamActor,
  );

  if (params.publish === false) {
    return { courseId: course.id, editionId: draft.id };
  }

  const published = await publishCourseEdition(draft.id, teamActor);
  return { courseId: course.id, editionId: published.edition.id };
}

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("destination screening end-to-end and UserResource authorization (I3-04)", () => {
  it("screens destinations deterministically via GET /api/estudiante/cribado and enforces negative authorization for all actors", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const validFrom = "2020-01-01";
    const validUntilFuture = "2099-12-31";
    const validUntilPast = "2021-12-31";

    // 1. Seed origin institution, centre, degree, plan, and another unrelated institution.
    const originInst = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `SCR-ORIG-${randomUUID().slice(0, 8)}`,
          name: "Universidad Origen Cribado",
          country: "España",
          website: "https://origin-scr.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const originCentre = await requireSavedId(
      saveEntry(
        "centre",
        null,
        {
          institutionId: originInst,
          name: "Escuela Superior Cribado",
          ...source,
        },
        teamActor,
      ),
    );
    const originDegree = await requireSavedId(
      saveEntry(
        "degree",
        null,
        {
          institutionId: originInst,
          centreId: originCentre,
          name: "Grado en Ingeniería Cribado",
          level: "Grado",
          ...source,
        },
        teamActor,
      ),
    );
    const originPlan = await requireSavedId(
      saveEntry(
        "studyPlan",
        null,
        {
          degreeId: originDegree,
          code: "PLAN-SCR-2026",
          validFrom,
          ...source,
        },
        teamActor,
      ),
    );

    const otherInst = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `SCR-OTHER-${randomUUID().slice(0, 8)}`,
          name: "Universidad Ajena",
          country: "España",
          website: "https://other-scr.example.test",
          ...source,
        },
        teamActor,
      ),
    );

    // 2. Seed three destination institutions: A (guides + 2 offers), B (no guides), C (expired agreement).
    const destA = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `SCR-DEST-A-${randomUUID().slice(0, 6)}`,
          name: "Universidad Destino Alpha",
          country: "Noruega",
          website: "https://alpha.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const destB = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `SCR-DEST-B-${randomUUID().slice(0, 6)}`,
          name: "Universidad Destino Beta Sin Guías",
          country: "Polonia",
          website: "https://beta.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const destC = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `SCR-DEST-C-${randomUUID().slice(0, 6)}`,
          name: "Universidad Destino Gamma Caducada",
          country: "Italia",
          website: "https://gamma.example.test",
          ...source,
        },
        teamActor,
      ),
    );

    // 3. Seed programmes, calls, agreements and offers.
    const prog1 = await requireSavedId(
      saveProgramme(
        null,
        {
          code: `SCR-KA131-${randomUUID().slice(0, 6)}`,
          name: "Erasmus+ Estudios Cribado",
          ...source,
        },
        teamActor,
      ),
    );
    const prog2 = await requireSavedId(
      saveProgramme(
        null,
        {
          code: `SCR-BILAT-${randomUUID().slice(0, 6)}`,
          name: "Convenio Bilateral Cribado",
          ...source,
        },
        teamActor,
      ),
    );

    const call1 = await requireSavedId(
      saveCall(
        null,
        {
          programmeId: prog1,
          institutionId: originInst,
          academicYear: "2026-27",
          title: "Convocatoria Erasmus+ 2026-27",
          applicationOpensAt: "2026-11-01",
          applicationClosesAt: "2026-12-15",
          deadlines: [
            {
              key: "solicitud",
              label: "Plazo de solicitud",
              startsAt: "2026-11-01",
              endsAt: "2026-12-15",
              sourceUrl: "https://origin-scr.example.test/plazos",
              sourceQuote:
                "Solicitud abierta del 1 de noviembre al 15 de diciembre.",
            },
          ],
          ...source,
        },
        teamActor,
      ),
    );
    const call2 = await requireSavedId(
      saveCall(
        null,
        {
          programmeId: prog2,
          institutionId: originInst,
          academicYear: "2026-27",
          title: "Convocatoria Bilateral 2026-27",
          ...source,
        },
        teamActor,
      ),
    );

    const agrA1 = await requireSavedId(
      saveAgreement(
        null,
        {
          programmeId: prog1,
          originInstitutionId: originInst,
          originCentreId: originCentre,
          destinationInstitutionId: destA,
          code: "AGR-A1",
          validFrom,
          validUntil: validUntilFuture,
          ...source,
        },
        teamActor,
      ),
    );
    const agrA2 = await requireSavedId(
      saveAgreement(
        null,
        {
          programmeId: prog2,
          originInstitutionId: originInst,
          destinationInstitutionId: destA,
          code: "AGR-A2",
          validFrom,
          validUntil: validUntilFuture,
          ...source,
        },
        teamActor,
      ),
    );
    const agrB = await requireSavedId(
      saveAgreement(
        null,
        {
          programmeId: prog1,
          originInstitutionId: originInst,
          destinationInstitutionId: destB,
          code: "AGR-B",
          validFrom,
          validUntil: validUntilFuture,
          ...source,
        },
        teamActor,
      ),
    );
    const agrCExpired = await requireSavedId(
      saveAgreement(
        null,
        {
          programmeId: prog1,
          originInstitutionId: originInst,
          destinationInstitutionId: destC,
          code: "AGR-C-OLD",
          validFrom,
          validUntil: validUntilPast,
          ...source,
        },
        teamActor,
      ),
    );

    await requireSavedId(
      saveOffer(
        null,
        {
          callId: call1,
          agreementId: agrA1,
          degreeId: originDegree,
          places: 2,
          months: "5",
          level: "Grado",
          languages: ["English"],
          languageRequirement: "B2 English",
          sourceUrl: "https://origin-scr.example.test/oferta-a1",
          sourceQuote:
            "2 plazas de 5 meses en Universidad Destino Alpha (KA131).",
        },
        teamActor,
      ),
    );
    await requireSavedId(
      saveOffer(
        null,
        {
          callId: call2,
          agreementId: agrA2,
          degreeId: originDegree,
          places: 3,
          months: "9",
          level: "Grado",
          languages: ["English"],
          sourceUrl: "https://origin-scr.example.test/oferta-a2",
          sourceQuote:
            "3 plazas de 9 meses en Universidad Destino Alpha (Bilateral).",
        },
        teamActor,
      ),
    );
    await requireSavedId(
      saveOffer(
        null,
        {
          callId: call1,
          agreementId: agrB,
          degreeId: originDegree,
          places: 1,
          months: "5",
          level: "Grado",
          languages: ["English"],
          sourceUrl: "https://origin-scr.example.test/oferta-b",
          sourceQuote: "1 plaza en Universidad Destino Beta.",
        },
        teamActor,
      ),
    );
    await requireSavedId(
      saveOffer(
        null,
        {
          callId: call1,
          agreementId: agrCExpired,
          degreeId: originDegree,
          places: 4,
          months: "5",
          level: "Grado",
          languages: ["English"],
          ...source,
        },
        teamActor,
      ),
    );

    // 4. Publish rules: centre-scoped period rule, institution-scoped language rule, and strict credit rule (must NOT filter single courses).
    const periodRuleId = await requireSavedId(
      saveRule(
        null,
        {
          institutionId: originInst,
          centreId: originCentre,
          degreeId: null,
          studyPlanId: null,
          type: "period",
          params: {
            compatible: {
              S1: ["S1"],
              S2: ["S2"],
              anual: ["S1", "S2", "anual"],
            },
          },
          status: "published",
          validFrom,
          validUntil: null,
          sourceUrl: "https://origin-scr.example.test/norma-periodo",
          sourceQuote:
            "Estancias S1 solo admiten asignaturas de primer cuatrimestre.",
        },
        teamActor,
      ),
    );
    const languageRuleId = await requireSavedId(
      saveRule(
        null,
        {
          institutionId: originInst,
          centreId: null,
          degreeId: null,
          studyPlanId: null,
          type: "language",
          params: { evidence: "declared_or_accredited", match: "any" },
          status: "published",
          validFrom,
          validUntil: null,
          sourceUrl: "https://origin-scr.example.test/norma-idioma",
          sourceQuote:
            "El idioma de impartición debe coincidir con uno declarado.",
        },
        teamActor,
      ),
    );
    await requireSavedId(
      saveRule(
        null,
        {
          institutionId: originInst,
          centreId: null,
          degreeId: null,
          studyPlanId: null,
          type: "block_credits",
          params: { system: "ECTS", tolerance: "0" },
          status: "published",
          validFrom,
          validUntil: null,
          sourceUrl: "https://origin-scr.example.test/norma-creditos",
          sourceQuote: "Coincidencia exacta de créditos por bloque.",
        },
        teamActor,
      ),
    );

    // 5. Seed published current editions for DEST-A (plus a superseded version and a draft).
    // Course 1: first published with 4 ECTS, then superseded with 3 ECTS (S1, English, contents + outcomes).
    await seedDestinationCourse({
      institutionId: destA,
      code: "ALF-101",
      title: "Algorithms",
      academicYear: "2026-27",
      credits: "4 ECTS",
      periodLabel: "First term",
      periodNormalized: "S1",
      languageLabel: "English",
      contents: "Old syllabus.",
      outcomes: "Old outcomes.",
    });
    await seedDestinationCourse({
      institutionId: destA,
      code: "ALF-101",
      title: "Algorithms",
      academicYear: "2026-27",
      credits: "3 ECTS",
      periodLabel: "First term",
      periodNormalized: "S1",
      languageLabel: "English",
      contents: "Graphs and dynamic programming.",
      outcomes: "Design efficient algorithms.",
    });
    // Course 2: unknown period (no period in guide -> 'desconocido'), English -> kept as no_confirmado!
    await seedDestinationCourse({
      institutionId: destA,
      code: "ALF-102",
      title: "Data Ethics",
      academicYear: "2026-27",
      credits: "6 ECTS",
      periodLabel: "",
      periodNormalized: "desconocido",
      languageLabel: "English",
      contents: "Privacy and algorithmic fairness.",
    });
    // Course 3: incompatible period (Second term -> S2), English -> excluded by period rule!
    await seedDestinationCourse({
      institutionId: destA,
      code: "ALF-103",
      title: "Spring Compilers",
      academicYear: "2026-27",
      credits: "6 ECTS",
      periodLabel: "Second term",
      periodNormalized: "S2",
      languageLabel: "English",
      contents: "Parsing and code generation.",
    });
    // Course 4: compatible period (S1), incompatible language (German) -> excluded by language rule!
    await seedDestinationCourse({
      institutionId: destA,
      code: "ALF-104",
      title: "Betriebssysteme",
      academicYear: "2026-27",
      credits: "6 ECTS",
      periodLabel: "First term",
      periodNormalized: "S1",
      languageLabel: "German",
      contents: "Kernels and scheduling.",
    });
    // Course 5: DRAFT only (must never be counted in screening!).
    await seedDestinationCourse({
      institutionId: destA,
      code: "ALF-DRAFT",
      title: "Unpublished Draft",
      academicYear: "2026-27",
      credits: "6 ECTS",
      periodLabel: "First term",
      periodNormalized: "S1",
      languageLabel: "English",
      contents: "Draft syllabus.",
      publish: false,
    });

    // 6. Create real authenticated users.
    const studentA = await signUpVerified();
    const studentB = await signUpVerified();
    const teamUser = await signUpVerified();
    await grantTeamRole({ email: teamUser.email });
    await sql().query(
      "UPDATE identity.membership SET revoked_at = now() WHERE user_id = $1 AND role = 'student'",
      [teamUser.userId],
    );

    const otherInstStudent = await signUpVerified();
    await sql().query(
      "UPDATE identity.membership SET revoked_at = now() WHERE user_id = $1 AND role = 'student'",
      [otherInstStudent.userId],
    );
    await sql().query(
      `INSERT INTO identity.membership (user_id, role, scope_type, scope_id, valid_from)
       VALUES ($1, 'student', 'institution', $2, now() - interval '1 day')`,
      [otherInstStudent.userId, otherInst],
    );

    const headersA = await signInHeaders(studentA.email);
    const headersB = await signInHeaders(studentB.email);
    const headersTeam = await signInHeaders(teamUser.email);
    await sql().query(
      'UPDATE identity."user" SET two_factor_enabled = true WHERE id = $1',
      [teamUser.userId],
    );
    const headersOtherInst = await signInHeaders(otherInstStudent.email);

    // 7. Student A saves their academic context.
    const ctxRes = await putContextRoute(
      makeRequest("/api/estudiante/contexto", "PUT", headersA, {
        institutionId: originInst,
        degreeId: originDegree,
        studyPlanId: originPlan,
        academicYear: "2026-27",
        period: "S1",
        languages: ["English"],
      }),
    );
    expect(ctxRes.status).toBe(201);
    const { context: contextA } = (await ctxRes.json()) as {
      context: { id: string };
    };

    // 8. Student A requests screening -> 200 with accurate AR-12 counts, citations, and multi-offer grouping.
    const screeningRes = await getScreeningRoute(
      makeRequest("/api/estudiante/cribado", "GET", headersA),
    );
    expect(screeningRes.status).toBe(200);
    expect(screeningRes.headers.get("cache-control")).toBe("private, no-store");
    const { screening } = (await screeningRes.json()) as {
      screening: DestinationScreeningReport;
    };

    expect(screening.aiUsed).toBe(false);
    expect(screening.asOf).toBe(today);
    expect(screening.contextId).toBe(contextA.id);
    expect(screening.evaluatedRuleIds).toEqual(
      [languageRuleId, periodRuleId].sort(),
    );
    // DEST-C (expired agreement) must NOT appear; only DEST-A and DEST-B.
    expect(screening.destinations).toHaveLength(2);
    expect(
      screening.destinations.map((d) => d.destinationInstitutionId),
    ).toEqual([destA, destB]);

    const alpha = screening.destinations[0];
    expect(alpha?.totalPlaces).toBe(5);
    expect(alpha?.offers).toHaveLength(2);
    expect(alpha?.coverage).toEqual({
      status: "disponible",
      totalCurrentEditions: 4,
      editionsWithContents: 4,
      editionsWithLearningOutcomes: 1,
      editionsWithAcademicDetails: 4,
    });
    // ALF-101 (3 ECTS, S1, English) -> candidata; ALF-102 (unknown period) -> no_confirmado;
    // ALF-103 (S2) -> excluida_por_norma; ALF-104 (German) -> excluida_por_norma.
    expect(alpha?.candidateCount).toBe(2);
    expect(alpha?.confirmedCandidateCount).toBe(1);
    expect(alpha?.unconfirmedCount).toBe(1);
    expect(alpha?.excludedByRuleCount).toBe(2);
    expect(alpha?.period.status).toBe("compatible");
    expect(alpha?.period.citations[0]?.ruleId).toBe(periodRuleId);
    expect(alpha?.language.status).toBe("compatible");
    expect(alpha?.language.citations[0]?.ruleId).toBe(languageRuleId);
    expect(alpha?.courses.find((c) => c.code === "ALF-101")?.creditsValue).toBe(
      "3",
    );
    expect(alpha?.courses.find((c) => c.code === "ALF-102")?.status).toBe(
      "no_confirmado",
    );
    expect(alpha?.courses.find((c) => c.code === "ALF-103")?.status).toBe(
      "excluida_por_norma",
    );
    expect(alpha?.courses.find((c) => c.code === "ALF-104")?.status).toBe(
      "excluida_por_norma",
    );

    const beta = screening.destinations[1];
    expect(beta?.coverage.status).toBe("sin_guias");
    expect(beta?.screeningStatus).toBe("sin_guias");
    expect(beta?.candidateCount).toBe(0);
    expect(beta?.language.status).toBe("compatible");

    // Product rule guard: zero forbidden academic words anywhere in payload.
    expect(JSON.stringify(screening)).not.toMatch(FORBIDDEN_ACADEMIC_WORDS);

    // 9. Optional callId & programmeId filters + validation.
    const byProg2Res = await getScreeningRoute(
      makeRequest(
        `/api/estudiante/cribado?programmeId=${prog2}`,
        "GET",
        headersA,
      ),
    );
    expect(byProg2Res.status).toBe(200);
    const byProg2Body = (await byProg2Res.json()) as {
      screening: DestinationScreeningReport;
    };
    expect(byProg2Body.screening.destinations).toHaveLength(1);
    expect(byProg2Body.screening.destinations[0]?.totalPlaces).toBe(3);

    const byCall1Res = await getScreeningRoute(
      makeRequest(`/api/estudiante/cribado?callId=${call1}`, "GET", headersA),
    );
    expect(byCall1Res.status).toBe(200);
    const byCall1Body = (await byCall1Res.json()) as {
      screening: DestinationScreeningReport;
    };
    expect(byCall1Body.screening.destinations).toHaveLength(2);
    expect(byCall1Body.screening.destinations[0]?.totalPlaces).toBe(2);

    expect(
      (
        await getScreeningRoute(
          makeRequest(
            "/api/estudiante/cribado?callId=not-a-uuid",
            "GET",
            headersA,
          ),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await getScreeningRoute(
          makeRequest("/api/estudiante/cribado?programmeId=", "GET", headersA),
        )
      ).status,
    ).toBe(400);

    // 10. Negative tests across EVERY actor and tampered identifiers (zero existence leak).
    // Visitor -> 401
    const visitorRes = await getScreeningRoute(
      makeRequest("/api/estudiante/cribado", "GET"),
    );
    expect(visitorRes.status).toBe(401);
    expect(visitorRes.headers.get("cache-control")).toBe("private, no-store");

    // Another student with tampered ownerUserId / victim contextId / random contextId -> 403
    expect(
      (
        await getScreeningRoute(
          makeRequest(
            `/api/estudiante/cribado?ownerUserId=${encodeURIComponent(studentA.userId)}`,
            "GET",
            headersB,
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await getScreeningRoute(
          makeRequest(
            `/api/estudiante/cribado?contextId=${contextA.id}`,
            "GET",
            headersB,
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await getScreeningRoute(
          makeRequest(
            `/api/estudiante/cribado?contextId=${randomUUID()}`,
            "GET",
            headersB,
          ),
        )
      ).status,
    ).toBe(403);

    // Student B cleanly without a saved context -> 200 with { screening: null }
    const emptyBRes = await getScreeningRoute(
      makeRequest("/api/estudiante/cribado", "GET", headersB),
    );
    expect(emptyBRes.status).toBe(200);
    expect(await emptyBRes.json()).toEqual({ screening: null });

    // Team member WITH 2FA (without student role or consent) -> 403
    expect(
      (
        await getScreeningRoute(
          makeRequest("/api/estudiante/cribado", "GET", headersTeam),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await getScreeningRoute(
          makeRequest(
            `/api/estudiante/cribado?ownerUserId=${encodeURIComponent(studentA.userId)}`,
            "GET",
            headersTeam,
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await getScreeningRoute(
          makeRequest(
            `/api/estudiante/cribado?contextId=${contextA.id}`,
            "GET",
            headersTeam,
          ),
        )
      ).status,
    ).toBe(403);

    // Institution-scoped student from another institution -> 403 on Student A's context
    expect(
      (
        await getScreeningRoute(
          makeRequest(
            `/api/estudiante/cribado?contextId=${contextA.id}`,
            "GET",
            headersOtherInst,
          ),
        )
      ).status,
    ).toBe(403);

    // Owner whose membership was replaced by another institution -> 403 (UserResource institution mismatch!)
    await sql().query(
      "UPDATE identity.membership SET revoked_at = now() WHERE user_id = $1 AND role = 'student'",
      [studentA.userId],
    );
    await sql().query(
      `INSERT INTO identity.membership (user_id, role, scope_type, scope_id, valid_from)
       VALUES ($1, 'student', 'institution', $2, now() - interval '1 day')`,
      [studentA.userId, otherInst],
    );
    expect(
      (
        await getScreeningRoute(
          makeRequest("/api/estudiante/cribado", "GET", headersA),
        )
      ).status,
    ).toBe(403);

    // Owner with expired membership -> 403
    await sql().query(
      "UPDATE identity.membership SET revoked_at = now() WHERE user_id = $1 AND role = 'student'",
      [studentA.userId],
    );
    await sql().query(
      `INSERT INTO identity.membership (user_id, role, scope_type, scope_id, valid_from, valid_until)
       VALUES ($1, 'student', 'global', NULL, now() - interval '2 days', now() - interval '1 hour')`,
      [studentA.userId],
    );
    expect(
      (
        await getScreeningRoute(
          makeRequest("/api/estudiante/cribado", "GET", headersA),
        )
      ).status,
    ).toBe(403);

    // Owner with future membership -> 403
    await sql().query(
      "UPDATE identity.membership SET revoked_at = now() WHERE user_id = $1 AND role = 'student'",
      [studentA.userId],
    );
    await sql().query(
      `INSERT INTO identity.membership (user_id, role, scope_type, scope_id, valid_from)
       VALUES ($1, 'student', 'global', NULL, now() + interval '1 day')`,
      [studentA.userId],
    );
    expect(
      (
        await getScreeningRoute(
          makeRequest("/api/estudiante/cribado", "GET", headersA),
        )
      ).status,
    ).toBe(403);

    // Owner with all memberships revoked -> 403
    await sql().query(
      "UPDATE identity.membership SET revoked_at = now() WHERE user_id = $1 AND role = 'student'",
      [studentA.userId],
    );
    expect(
      (
        await getScreeningRoute(
          makeRequest("/api/estudiante/cribado", "GET", headersA),
        )
      ).status,
    ).toBe(403);

    // 11. Verify PII-free audit trail for screening evaluations.
    const { rows: auditRows } = await sql().query(
      `SELECT action, subject_type, subject_id, actor_user_id, metadata
       FROM audit.event
       WHERE subject_id = $1 AND action = 'engine.screening_evaluated'
       ORDER BY occurred_at`,
      [contextA.id],
    );
    expect(auditRows.length).toBeGreaterThanOrEqual(3);
    for (const row of auditRows) {
      expect(row.actor_user_id).toBe(studentA.userId);
      expect(row.subject_type).toBe("student_context");
      expect(row.metadata).toMatchObject({ aiUsed: false });
      expect(JSON.stringify(row)).not.toContain(studentA.email);
    }
  });

  it("reports no_se_puede_comprobar and discards zero courses when no sourced rules exist for the origin institution", async () => {
    const noRulesInst = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `SCR-NORULES-${randomUUID().slice(0, 8)}`,
          name: "Universidad Sin Normas",
          country: "España",
          website: "https://norules.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const noRulesDegree = await requireSavedId(
      saveEntry(
        "degree",
        null,
        {
          institutionId: noRulesInst,
          name: "Grado Sin Normas",
          level: "Grado",
          ...source,
        },
        teamActor,
      ),
    );
    const destNoRules = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: `SCR-DEST-NR-${randomUUID().slice(0, 6)}`,
          name: "Universidad Destino Sin Normas",
          country: "Suecia",
          website: "https://dest-nr.example.test",
          ...source,
        },
        teamActor,
      ),
    );
    const prog = await requireSavedId(
      saveProgramme(
        null,
        {
          code: `SCR-NR-P-${randomUUID().slice(0, 6)}`,
          name: "Programa Sin Normas",
          ...source,
        },
        teamActor,
      ),
    );
    const callId = await requireSavedId(
      saveCall(
        null,
        {
          programmeId: prog,
          institutionId: noRulesInst,
          academicYear: "2026-27",
          title: "Convocatoria Sin Normas 2026-27",
          ...source,
        },
        teamActor,
      ),
    );
    const agreementId = await requireSavedId(
      saveAgreement(
        null,
        {
          programmeId: prog,
          originInstitutionId: noRulesInst,
          destinationInstitutionId: destNoRules,
          validFrom: "2020-01-01",
          validUntil: "2099-12-31",
          ...source,
        },
        teamActor,
      ),
    );
    await requireSavedId(
      saveOffer(
        null,
        {
          callId,
          agreementId,
          degreeId: noRulesDegree,
          places: 2,
          months: "5",
          languages: ["Swedish"],
          ...source,
        },
        teamActor,
      ),
    );
    await seedDestinationCourse({
      institutionId: destNoRules,
      code: "NR-101",
      title: "Spring Swedish Systems",
      academicYear: "2026-27",
      credits: "7.5 hp",
      periodLabel: "Second term",
      periodNormalized: "S2",
      languageLabel: "Swedish",
      contents: "Systems programming.",
    });

    const student = await signUpVerified();
    const headers = await signInHeaders(student.email);
    const saveRes = await putContextRoute(
      makeRequest("/api/estudiante/contexto", "PUT", headers, {
        institutionId: noRulesInst,
        degreeId: noRulesDegree,
        academicYear: "2026-27",
        period: "S1",
        languages: ["English"],
      }),
    );
    expect(saveRes.status).toBe(201);

    const res = await getScreeningRoute(
      makeRequest("/api/estudiante/cribado", "GET", headers),
    );
    expect(res.status).toBe(200);
    const { screening } = (await res.json()) as {
      screening: DestinationScreeningReport;
    };
    expect(screening.destinations).toHaveLength(1);
    const dest = screening.destinations[0];
    expect(dest?.period).toEqual({
      status: "no_se_puede_comprobar",
      citations: [],
      reason: "no_applicable_sourced_rule",
    });
    expect(dest?.language).toEqual({
      status: "no_se_puede_comprobar",
      citations: [],
      reason: "no_applicable_sourced_rule",
    });
    expect(dest?.candidateCount).toBe(1);
    expect(dest?.unconfirmedCount).toBe(1);
    expect(dest?.excludedByRuleCount).toBe(0);
    expect(dest?.screeningStatus).toBe("sin_normas_verificables");
  });
});
