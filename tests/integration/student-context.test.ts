import { resolveCourse } from "@ea/catalog";
import { closeDb } from "@ea/db";
import { getAuth, grantTeamRole } from "@ea/identity";
import { saveEntry } from "@ea/institutions";
import { afterAll, describe, expect, it } from "vitest";
import {
  DELETE as deleteByIdRoute,
  GET as getByIdRoute,
  PUT as putByIdRoute,
} from "../../apps/web/src/app/api/estudiante/contexto/[contextId]/route.ts";
import {
  DELETE as deleteOwnRoute,
  GET as getOwnRoute,
  PUT as putOwnRoute,
} from "../../apps/web/src/app/api/estudiante/contexto/route.ts";
import {
  closeSql,
  cookieHeaders,
  newEmail,
  PASSWORD,
  sql,
  verificationTokenFor,
} from "./helpers.ts";

const teamActor = "synthetic-context-setup-team";
const source = {
  sourceUrl: "https://example.test/context-setup",
  sourceQuote: "Fuente académica ficticia para pruebas de contexto.",
};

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

async function requireSavedId(
  promise: Promise<{ ok: true; id: string } | { ok: false; error: string }>,
): Promise<string> {
  const res = await promise;
  if (!res.ok) throw new Error(res.error);
  return res.id;
}

function makeRequest(
  path: string,
  method: "GET" | "PUT" | "DELETE",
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

afterAll(async () => {
  await closeDb();
  await closeSql();
});

describe("student academic context and UserResource authorization through real route handlers (I2-08)", () => {
  it("enforces owner-only UserResource access, rejects tampered IDs, team without consent, and supports self-deletion", async () => {
    // 1. Seed two synthetic institutions, degrees, plan/cohort and origin courses.
    const instA = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: "CTX-INST-A",
          name: "Universidad Origen A",
          country: "España",
          website: "https://a.example.test",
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
          institutionId: instA,
          name: "Grado A",
          level: "Grado",
          ...source,
        },
        teamActor,
      ),
    );
    const planA = await requireSavedId(
      saveEntry(
        "studyPlan",
        null,
        {
          degreeId: degreeA,
          code: "PLAN-A-2026",
          validFrom: "2026-09-01",
          ...source,
        },
        teamActor,
      ),
    );
    const cohortA = await requireSavedId(
      saveEntry(
        "planCohort",
        null,
        {
          studyPlanId: planA,
          academicYear: "2026-27",
          ...source,
        },
        teamActor,
      ),
    );
    const courseA1 = await resolveCourse(
      {
        institutionId: instA,
        code: "CTX-101",
        title: "Algoritmos Ficticios",
      },
      teamActor,
    );

    const instB = await requireSavedId(
      saveEntry(
        "institution",
        null,
        {
          code: "CTX-INST-B",
          name: "Universidad Origen B",
          country: "España",
          website: "https://b.example.test",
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
          institutionId: instB,
          name: "Grado B",
          level: "Grado",
          ...source,
        },
        teamActor,
      ),
    );
    const courseB1 = await resolveCourse(
      {
        institutionId: instB,
        code: "CTX-201",
        title: "Sistemas Ficticios B",
      },
      teamActor,
    );

    // 2. Create real authenticated users: Student A, Student B, Team Member (with MFA), and Institution-Scoped Student C.
    const studentA = await signUpVerified();
    const studentB = await signUpVerified();
    const teamUser = await signUpVerified();
    await grantTeamRole({ email: teamUser.email });
    // Revoke teamUser's initial student membership so teamUser is pure global team+MFA.
    await sql().query(
      "UPDATE identity.membership SET revoked_at = now() WHERE user_id = $1 AND role = 'student'",
      [teamUser.userId],
    );

    const scopedStudent = await signUpVerified();
    await sql().query(
      "UPDATE identity.membership SET revoked_at = now() WHERE user_id = $1 AND role = 'student'",
      [scopedStudent.userId],
    );
    await sql().query(
      `INSERT INTO identity.membership (user_id, role, scope_type, scope_id, valid_from)
       VALUES ($1, 'student', 'institution', $2, now() - interval '1 day')`,
      [scopedStudent.userId, instA],
    );

    const headersA = await signInHeaders(studentA.email);
    const headersB = await signInHeaders(studentB.email);
    const headersTeam = await signInHeaders(teamUser.email);
    await sql().query(
      'UPDATE identity."user" SET two_factor_enabled = true WHERE id = $1',
      [teamUser.userId],
    );
    const headersScoped = await signInHeaders(scopedStudent.email);

    // 3. Visitor gets 401 across GET/PUT/DELETE.
    expect(
      (await getOwnRoute(makeRequest("/api/estudiante/contexto", "GET")))
        .status,
    ).toBe(401);
    expect(
      (
        await putOwnRoute(
          makeRequest("/api/estudiante/contexto", "PUT", undefined, {
            institutionId: instA,
            degreeId: degreeA,
            period: "S1",
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (await deleteOwnRoute(makeRequest("/api/estudiante/contexto", "DELETE")))
        .status,
    ).toBe(401);

    // 4. Student A creates their own academic context (resolving studyPlanId from planCohortId).
    const createRes = await putOwnRoute(
      makeRequest("/api/estudiante/contexto", "PUT", headersA, {
        institutionId: instA,
        degreeId: degreeA,
        planCohortId: cohortA,
        academicYear: "2026-27",
        period: "S1",
        languages: ["Inglés", "inglés"],
        originCourseIds: [courseA1.id],
      }),
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get("cache-control")).toBe("private, no-store");
    const createdBody = (await createRes.json()) as {
      created: boolean;
      context: {
        id: string;
        userId: string;
        institutionId: string;
        degreeId: string;
        studyPlanId: string | null;
        planCohortId: string | null;
        period: string;
        languages: string[];
        originCourseIds: string[];
      };
    };
    expect(createdBody.created).toBe(true);
    expect(createdBody.context.userId).toBe(studentA.userId);
    expect(createdBody.context.studyPlanId).toBe(planA);
    expect(createdBody.context.languages).toEqual(["Inglés"]);
    expect(createdBody.context.originCourseIds).toEqual([courseA1.id]);

    const contextIdA = createdBody.context.id;

    // 5. Rejects unknown fields (files/transcripts/grades/ownerUserId spoofing) and mismatched institution references.
    expect(
      (
        await putOwnRoute(
          makeRequest("/api/estudiante/contexto", "PUT", headersA, {
            institutionId: instA,
            degreeId: degreeA,
            period: "S1",
            transcript: "expediente.pdf",
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await putOwnRoute(
          makeRequest("/api/estudiante/contexto", "PUT", headersA, {
            institutionId: instA,
            degreeId: degreeB,
            period: "S1",
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await putOwnRoute(
          makeRequest("/api/estudiante/contexto", "PUT", headersA, {
            institutionId: instA,
            degreeId: degreeA,
            period: "S1",
            originCourseIds: [courseB1.id],
          }),
        )
      ).status,
    ).toBe(400);

    // 6. Negative tests — ANOTHER STUDENT cannot read, overwrite or delete Student A's context via tampered IDs.
    expect(
      (
        await getByIdRoute(
          makeRequest(
            `/api/estudiante/contexto/${contextIdA}`,
            "GET",
            headersB,
          ),
          { params: Promise.resolve({ contextId: contextIdA }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await putByIdRoute(
          makeRequest(
            `/api/estudiante/contexto/${contextIdA}`,
            "PUT",
            headersB,
            {
              institutionId: instB,
              degreeId: degreeB,
              period: "S2",
            },
          ),
          { params: Promise.resolve({ contextId: contextIdA }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await deleteByIdRoute(
          makeRequest(
            `/api/estudiante/contexto/${contextIdA}`,
            "DELETE",
            headersB,
          ),
          { params: Promise.resolve({ contextId: contextIdA }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await getOwnRoute(
          makeRequest(
            `/api/estudiante/contexto?ownerUserId=${encodeURIComponent(studentA.userId)}`,
            "GET",
            headersB,
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await deleteOwnRoute(
          makeRequest(
            `/api/estudiante/contexto?ownerUserId=${encodeURIComponent(studentA.userId)}`,
            "DELETE",
            headersB,
          ),
        )
      ).status,
    ).toBe(403);

    // 7. Negative tests — TEAM MEMBER WITH MFA (without consent) gets 403 on Student A's context.
    expect(
      (
        await getByIdRoute(
          makeRequest(
            `/api/estudiante/contexto/${contextIdA}`,
            "GET",
            headersTeam,
          ),
          { params: Promise.resolve({ contextId: contextIdA }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await deleteByIdRoute(
          makeRequest(
            `/api/estudiante/contexto/${contextIdA}`,
            "DELETE",
            headersTeam,
          ),
          { params: Promise.resolve({ contextId: contextIdA }) },
        )
      ).status,
    ).toBe(403);

    // 8. Negative test — INSTITUTION-SCOPED STUDENT (instA) tampering institutionId=instB gets 403,
    // while saving under their own instA succeeds.
    expect(
      (
        await putOwnRoute(
          makeRequest("/api/estudiante/contexto", "PUT", headersScoped, {
            institutionId: instB,
            degreeId: degreeB,
            period: "S1",
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await putOwnRoute(
          makeRequest("/api/estudiante/contexto", "PUT", headersScoped, {
            institutionId: instA,
            degreeId: degreeA,
            period: "S2",
            languages: ["Alemán"],
          }),
        )
      ).status,
    ).toBe(201);

    // 9. Student A updates and then self-deletes their own context cleanly.
    const updateRes = await putByIdRoute(
      makeRequest(`/api/estudiante/contexto/${contextIdA}`, "PUT", headersA, {
        institutionId: instA,
        degreeId: degreeA,
        studyPlanId: planA,
        academicYear: "2027-28",
        period: "anual",
        languages: ["Inglés", "Francés"],
        originCourseIds: [courseA1.id],
      }),
      { params: Promise.resolve({ contextId: contextIdA }) },
    );
    expect(updateRes.status).toBe(200);

    const readBack = await getOwnRoute(
      makeRequest("/api/estudiante/contexto", "GET", headersA),
    );
    expect(readBack.status).toBe(200);
    const readJson = (await readBack.json()) as {
      context: { period: string; languages: string[] } | null;
    };
    expect(readJson.context?.period).toBe("anual");
    expect(readJson.context?.languages).toEqual(["Inglés", "Francés"]);

    const delRes = await deleteOwnRoute(
      makeRequest("/api/estudiante/contexto", "DELETE", headersA),
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true, id: contextIdA });

    const afterDel = await getOwnRoute(
      makeRequest("/api/estudiante/contexto", "GET", headersA),
    );
    expect(afterDel.status).toBe(200);
    expect(await afterDel.json()).toEqual({ context: null });

    // 10. Audit trail records create, update and delete with opaque IDs only (zero emails or texts).
    const { rows: auditRows } = await sql().query(
      "SELECT action, subject_type, subject_id, actor_user_id, metadata::text AS metadata FROM audit.event WHERE subject_id = $1 ORDER BY occurred_at",
      [contextIdA],
    );
    expect(auditRows).toEqual([
      {
        action: "mobility.context_created",
        subject_type: "student_context",
        subject_id: contextIdA,
        actor_user_id: studentA.userId,
        metadata: "{}",
      },
      {
        action: "mobility.context_updated",
        subject_type: "student_context",
        subject_id: contextIdA,
        actor_user_id: studentA.userId,
        metadata: "{}",
      },
      {
        action: "mobility.context_deleted",
        subject_type: "student_context",
        subject_id: contextIdA,
        actor_user_id: studentA.userId,
        metadata: "{}",
      },
    ]);
  });
});
