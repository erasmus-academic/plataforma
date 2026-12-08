import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import {
  createCourseDraft,
  type FieldFragmentRefs,
  publishCourseEdition,
  resolveCourse,
} from "@ea/catalog";
import { closeDb } from "@ea/db";
import { containsForbiddenAcademicTerm } from "@ea/engine";
import { type EntryKind, saveEntry } from "@ea/institutions";
import {
  type ConnectorExtractionProfile,
  extractCapture,
  recordCaptureReview,
  registerSource,
} from "@ea/sources";
import { expect, type Page } from "@playwright/test";
import pg from "pg";
import {
  attachRandomAuthIp,
  expectPath,
  newEmail,
  signUpAndVerify,
  test,
} from "./helpers.ts";

const CONTEXT_PATH = "/estudiante/contexto";
const REGISTRY_URL = "https://example.test/i2-08-context-ui";
const ACTOR_TEAM = "synthetic-e2e-context-team";

const profile: ConnectorExtractionProfile = {
  profileId: "synthetic-e2e-context",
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

async function checkAxe(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.filter(
      ({ impact }) => impact === "serious" || impact === "critical",
    ),
  ).toEqual([]);
}

async function save(kind: EntryKind, values: object): Promise<string> {
  const res = await saveEntry(
    kind,
    null,
    {
      ...values,
      sourceUrl: REGISTRY_URL,
      sourceQuote: "Cita institucional ficticia para pruebas I2-08.",
    },
    ACTOR_TEAM,
  );
  if (!res.ok) throw new Error(`Save failed: ${res.error}`);
  return res.id;
}

async function seedPublishedCourse(
  sql: pg.Pool,
  input: {
    institutionId: string;
    code: string;
    title: string;
  },
) {
  const source = await registerSource({
    institutionId: input.institutionId,
    url: `https://example.test/i2-08-guia/${randomUUID()}`,
    kind: "html",
    connector: profile.profileId,
  });
  const course = await resolveCourse(
    {
      institutionId: input.institutionId,
      code: input.code,
      title: input.title,
    },
    ACTOR_TEAM,
  );
  const captureId = randomUUID();
  await sql.query(
    `INSERT INTO sources.capture (id, source_id, source_url, status, content_type, file_key, captured_at)
     VALUES ($1, $2, $3, 'downloaded', 'text/html', $4, now())`,
    [captureId, source.id, source.url, `captures/${randomUUID()}`],
  );
  const bytes = Buffer.from(
    `<h1>${input.title}</h1><p>Code: ${input.code}</p><p>Credits: 6 ECTS</p>
     <p>Period: S1</p><p>Language: Español</p>
     <p id="contents">Contenidos sintéticos.</p><p id="outcomes">Resultados sintéticos.</p>`,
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
    decidedBy: ACTOR_TEAM,
  });
  const refs: FieldFragmentRefs = {};
  for (const fragment of extracted.fragments) {
    if (fragment.field === "section") continue;
    const list = refs[fragment.field] ?? [];
    list.push(fragment.id);
    refs[fragment.field] = list;
  }
  const draft = await createCourseDraft(
    {
      courseId: course.id,
      academicYear: "2026-27",
      extractionId: extracted.extraction.id,
      fieldFragmentRefs: refs,
      periodNormalized: "S1",
    },
    ACTOR_TEAM,
  );
  await publishCourseEdition(draft.id, ACTOR_TEAM);
  return course;
}

test.describe("student academic context UI (I2-08)", () => {
  test("redirects unauthenticated visitors to sign-in", async ({ page }) => {
    await page.goto(CONTEXT_PATH);
    await expectPath(page, "/entrar");
  });

  test("allows saving, editing, and deleting academic context with zero axe violations and strict student isolation", async ({
    page,
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
    if (!dbUrl) throw new Error("DATABASE_URL is required for E2E tests");
    const sql = new pg.Pool({ connectionString: dbUrl });

    try {
      const suffix = randomUUID().slice(0, 8);
      const institutionId = await save("institution", {
        code: `CTX-UNI-${suffix}`,
        name: `Universidad Contexto ${suffix}`,
        country: "ES",
        website: REGISTRY_URL,
      });
      const degreeId = await save("degree", {
        institutionId,
        centreId: null,
        name: `Grado Contexto ${suffix}`,
        level: "grado",
      });
      const studyPlanId = await save("studyPlan", {
        degreeId,
        code: `PLAN-${suffix}`,
        validFrom: "2024-09-01",
        validUntil: null,
        previousId: null,
      });
      const cohortId = await save("planCohort", {
        degreeId,
        studyPlanId,
        academicYear: "2025-26",
      });
      const course = await seedPublishedCourse(sql, {
        institutionId,
        code: `CTX-${suffix}`,
        title: `Sistemas Distribuidos ${suffix}`,
      });

      const email = newEmail("ctx-student");
      await signUpAndVerify(page, email, "ContextoTest!2026");

      await page.goto("/estudiante");
      // Without a context, the next step of the home leads to it (M6-04).
      await page
        .getByRole("complementary", { name: "Completa tu contexto académico" })
        .getByRole("link", { name: "Completar contexto" })
        .click();
      await expectPath(page, CONTEXT_PATH);

      const pageText = (await page.locator("main").textContent()) ?? "";
      expect(containsForbiddenAcademicTerm(pageText)).toBe(false);
      await checkAxe(page);

      await page
        .getByLabel("Universidad de origen")
        .selectOption(institutionId);
      await page.getByLabel("Titulación").selectOption(degreeId);
      await page
        .getByLabel("Plan de estudios (opcional)")
        .selectOption(studyPlanId);
      await page
        .getByLabel("Cohorte de acceso (opcional)")
        .selectOption(cohortId);
      await page.getByLabel("Curso de movilidad (opcional)").fill("2026-27");
      await page.getByLabel("Periodo de movilidad").selectOption("S2");
      await page
        .getByLabel("Idiomas en los que puedes cursar asignaturas")
        .fill("Inglés, Español");
      await page.getByLabel(`CTX-${suffix}`, { exact: false }).check();

      await page
        .getByRole("button", { name: "Guardar contexto académico" })
        .click();
      await expect(
        page.getByText("Hemos guardado tu contexto académico."),
      ).toBeVisible();

      // Reload and confirm persisted state + read contextId from private API.
      await page.reload();
      await expect(page.getByLabel("Universidad de origen")).toHaveValue(
        institutionId,
      );
      await expect(page.getByLabel("Periodo de movilidad")).toHaveValue("S2");
      await expect(
        page.getByLabel(`CTX-${suffix}`, { exact: false }),
      ).toBeChecked();

      const ownResponse = await page.request.get("/api/estudiante/contexto");
      expect(ownResponse.status()).toBe(200);
      const ownData = (await ownResponse.json()) as {
        context: { id: string; originCourseIds: string[] };
      };
      expect(ownData.context.originCourseIds).toEqual([course.id]);

      // Negative isolation: a second student cannot access or delete this context.
      const otherBrowserContext = await browser.newContext();
      await attachRandomAuthIp(otherBrowserContext);
      const otherPage = await otherBrowserContext.newPage();
      try {
        await signUpAndVerify(
          otherPage,
          newEmail("ctx-other"),
          "OtroEstudiante!2026",
        );
        const forbiddenGet = await otherPage.request.get(
          `/api/estudiante/contexto/${ownData.context.id}`,
        );
        expect(forbiddenGet.status()).toBe(403);
        const forbiddenDelete = await otherPage.request.delete(
          `/api/estudiante/contexto/${ownData.context.id}`,
        );
        expect(forbiddenDelete.status()).toBe(403);
      } finally {
        await otherBrowserContext.close();
      }

      // Navigate to /estudiante/comparar and confirm the empty-context alert is gone.
      await page.goto("/estudiante/comparar");
      await expect(
        page.getByText("Configura primero tu contexto académico"),
      ).toHaveCount(0);

      // Return to /estudiante/contexto and self-delete the saved context.
      await page.goto(CONTEXT_PATH);
      await page
        .getByRole("button", { name: "Borrar contexto académico" })
        .click();
      await page.getByRole("button", { name: "Confirmar borrado" }).click();
      await expect(
        page.getByText("Hemos borrado tu contexto académico."),
      ).toBeVisible();
      await expect(page).toHaveTitle(/Mi contexto académico/);
      await checkAxe(page);

      const afterDelete = await page.request.get("/api/estudiante/contexto");
      expect(afterDelete.status()).toBe(200);
      const afterData = (await afterDelete.json()) as { context: null };
      expect(afterData.context).toBeNull();
    } finally {
      await sql.end();
      await closeDb();
    }
  });
});
