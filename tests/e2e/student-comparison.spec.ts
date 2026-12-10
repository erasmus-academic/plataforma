import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import {
  createCourseDraft,
  type FieldFragmentRefs,
  publishCourseEdition,
  resolveCourse,
} from "@ea/catalog";
import { closeDb } from "@ea/db";
import { ANALYSIS_DISCLAIMER, containsForbiddenAcademicTerm } from "@ea/engine";
import {
  type EntryKind,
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
import { expect, type Page } from "@playwright/test";
import pg from "pg";
import {
  attachRandomAuthIp,
  expectPath,
  newEmail,
  signUpAndVerify,
  test,
  waitForAnimations,
} from "./helpers.ts";

const COMPARISON_PATH = "/estudiante/comparar";
const REGISTRY_URL = "https://example.test/i3-05-registro";
const DEADLINE_URL = "https://example.test/i3-05-plazos";
const ACTOR_TEAM = "synthetic-e2e-comparison-team";

const profile: ConnectorExtractionProfile = {
  profileId: "synthetic-e2e-comparison",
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
  // The detail and the phone sheet fade in; axe must see the final colours.
  await waitForAnimations(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.filter(
      ({ impact }) => impact === "serious" || impact === "critical",
    ),
  ).toEqual([]);
}

async function requireSavedId(
  promise: Promise<{ ok: true; id: string } | { ok: false; error: string }>,
): Promise<string> {
  const res = await promise;
  if (!res.ok) throw new Error(`Save failed: ${res.error}`);
  return res.id;
}

async function save(kind: EntryKind, values: object) {
  return requireSavedId(
    saveEntry(
      kind,
      null,
      {
        ...values,
        sourceUrl: REGISTRY_URL,
        sourceQuote: "Cita institucional ficticia para pruebas I3-05.",
      },
      ACTOR_TEAM,
    ),
  );
}

async function seedPublishedDestinationGuide(
  sql: pg.Pool,
  input: {
    institutionId: string;
    code: string;
    title: string;
    periodRaw: string | null;
    periodNormalized: "S1" | "S2" | "anual" | "desconocido";
    language: string | null;
  },
) {
  const source = await registerSource({
    institutionId: input.institutionId,
    url: `https://example.test/i3-05-guia/${randomUUID()}`,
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
     VALUES ($1, $2, $3, 'downloaded', 'text/html', $4, $5)`,
    [
      captureId,
      source.id,
      `https://example.test/i3-05-guia/${input.code.toLowerCase()}`,
      `captures/${randomUUID()}`,
      new Date("2026-09-15T10:00:00Z"),
    ],
  );
  const html = [
    `<h1>${input.title}</h1>`,
    `<p>Code: ${input.code}</p>`,
    "<p>Credits: 6 ECTS</p>",
    input.periodRaw ? `<p>Period: ${input.periodRaw}</p>` : "",
    input.language ? `<p>Language: ${input.language}</p>` : "",
    `<p id="contents">Contenidos sintéticos de ${input.title}.</p>`,
    `<p id="outcomes">Resultados sintéticos de ${input.title}.</p>`,
  ].join("\n");

  const { extraction, fragments } = await extractCapture({
    captureId,
    profile,
    files: {
      get: async () => Buffer.from(html),
      put: async () => {
        throw new Error("Unexpected file write");
      },
      exists: async () => true,
    },
  });
  const fieldFragmentRefs: FieldFragmentRefs = {};
  for (const fragment of fragments) {
    if (fragment.field === "section") continue;
    const refs = fieldFragmentRefs[fragment.field] ?? [];
    refs.push(fragment.id);
    fieldFragmentRefs[fragment.field] = refs;
  }
  const draft = await createCourseDraft(
    {
      courseId: course.id,
      academicYear: "2026-27",
      extractionId: extraction.id,
      fieldFragmentRefs,
      periodNormalized: input.periodNormalized,
    },
    ACTOR_TEAM,
  );
  await recordCaptureReview({
    captureId,
    decision: "published",
    decidedBy: ACTOR_TEAM,
    notes: "Revisión ficticia I3-05.",
  });
  await publishCourseEdition(draft.id, ACTOR_TEAM);
}

async function seedComparisonScenario() {
  const tag = randomUUID().slice(0, 8);
  const originName = `Universidad Origen Comp ${tag}`;
  const destReadyName = `Universidad Destino Lista ${tag}`;
  const destUnknownName = `Universidad Destino Sin Confirmar ${tag}`;

  const originInstitutionId = await save("institution", {
    code: `CMP-ORIG-${tag}`,
    name: originName,
    country: "España",
    website: REGISTRY_URL,
  });
  const destReadyId = await save("institution", {
    code: `CMP-DEST-A-${tag}`,
    name: destReadyName,
    country: "Noruega",
    website: REGISTRY_URL,
  });
  const destUnknownId = await save("institution", {
    code: `CMP-DEST-B-${tag}`,
    name: destUnknownName,
    country: "Polonia",
    website: REGISTRY_URL,
  });
  const degreeId = await save("degree", {
    institutionId: originInstitutionId,
    name: `Grado Comp E2E ${tag}`,
    level: "Grado",
  });
  const studyPlanId = await save("studyPlan", {
    degreeId,
    code: `PLAN-CMP-${tag}`,
    validFrom: "2026-09-01",
  });

  await requireSavedId(
    saveRule(
      null,
      {
        institutionId: originInstitutionId,
        centreId: null,
        degreeId,
        studyPlanId: null,
        type: "period",
        status: "published",
        params: { compatible: { S1: ["S1", "anual"] } },
        validFrom: "2026-01-01",
        validUntil: null,
        sourceUrl: `${REGISTRY_URL}/norma-periodo`,
        sourceQuote: "Coincidencia de cuatrimestre S1.",
      },
      ACTOR_TEAM,
    ),
  );
  await requireSavedId(
    saveRule(
      null,
      {
        institutionId: originInstitutionId,
        centreId: null,
        degreeId,
        studyPlanId: null,
        type: "language",
        status: "published",
        params: { evidence: "declared_or_accredited", match: "any" },
        validFrom: "2026-01-01",
        validUntil: null,
        sourceUrl: `${REGISTRY_URL}/norma-idioma`,
        sourceQuote: "Idioma acreditado o declarado.",
      },
      ACTOR_TEAM,
    ),
  );

  const programmeId = await requireSavedId(
    saveProgramme(
      null,
      {
        code: `CMP-PROG-${tag}`,
        name: "Movilidad Europea Ficticia",
        sourceUrl: REGISTRY_URL,
        sourceQuote: "Programa ficticio de movilidad.",
      },
      ACTOR_TEAM,
    ),
  );
  const callId = await requireSavedId(
    saveCall(
      null,
      {
        programmeId,
        institutionId: originInstitutionId,
        academicYear: "2026-27",
        title: `Convocatoria 2026-27 (${tag})`,
        applicationOpensAt: "2026-11-01",
        applicationClosesAt: "2026-12-20",
        deadlines: [
          {
            key: "solicitud",
            label: "Plazo de solicitud general",
            startsAt: "2026-11-01",
            endsAt: "2026-12-20",
            sourceUrl: DEADLINE_URL,
            sourceQuote: "Del 1 de noviembre al 20 de diciembre.",
          },
        ],
        sourceUrl: DEADLINE_URL,
        sourceQuote: "Convocatoria ficticia 2026-27.",
      },
      ACTOR_TEAM,
    ),
  );

  const agrA = await requireSavedId(
    saveAgreement(
      null,
      {
        programmeId,
        originInstitutionId,
        destinationInstitutionId: destReadyId,
        code: `AGR-A-${tag}`,
        validFrom: "2026-01-01",
        validUntil: "2028-12-31",
        sourceUrl: REGISTRY_URL,
        sourceQuote: "Convenio ficticio A.",
      },
      ACTOR_TEAM,
    ),
  );
  const agrB = await requireSavedId(
    saveAgreement(
      null,
      {
        programmeId,
        originInstitutionId,
        destinationInstitutionId: destUnknownId,
        code: `AGR-B-${tag}`,
        validFrom: "2026-01-01",
        validUntil: "2028-12-31",
        sourceUrl: REGISTRY_URL,
        sourceQuote: "Convenio ficticio B.",
      },
      ACTOR_TEAM,
    ),
  );

  const offerAId = await requireSavedId(
    saveOffer(
      null,
      {
        callId,
        agreementId: agrA,
        degreeId,
        places: 3,
        months: "5",
        level: "Grado",
        languages: ["Inglés"],
        sourceUrl: `${REGISTRY_URL}/oferta-a`,
        sourceQuote: "3 plazas en destino A.",
      },
      ACTOR_TEAM,
    ),
  );
  await requireSavedId(
    saveOffer(
      null,
      {
        callId,
        agreementId: agrB,
        degreeId,
        places: 2,
        months: "5",
        level: "Grado",
        languages: [],
        sourceUrl: `${REGISTRY_URL}/oferta-b`,
        sourceQuote: "2 plazas en destino B.",
      },
      ACTOR_TEAM,
    ),
  );

  const sql = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL });
  try {
    await seedPublishedDestinationGuide(sql, {
      institutionId: destReadyId,
      code: `CMP-DB-${tag}`,
      title: "Database Systems Comp",
      periodRaw: "S1",
      periodNormalized: "S1",
      language: "Inglés",
    });
    await seedPublishedDestinationGuide(sql, {
      institutionId: destUnknownId,
      code: `CMP-UNK-${tag}`,
      title: "Seminar Unknown Meta",
      periodRaw: null,
      periodNormalized: "desconocido",
      language: null,
    });
  } finally {
    await sql.end();
    await closeDb();
  }

  return {
    originInstitutionId,
    degreeId,
    studyPlanId,
    destReadyId,
    destReadyName,
    destUnknownId,
    destUnknownName,
    offerAId,
  };
}

test("a visitor is redirected to sign in on /estudiante/comparar and gets 401 on /api/estudiante/cribado", async ({
  page,
  request,
}) => {
  await page.goto(COMPARISON_PATH);
  await expectPath(page, "/entrar");
  expect(new URL(page.url()).searchParams.get("siguiente")).toBe(
    COMPARISON_PATH,
  );

  const apiRes = await request.get("/api/estudiante/cribado");
  expect(apiRes.status()).toBe(401);
  expect(apiRes.headers()["cache-control"]).toBe("private, no-store");
});

test("student compares studied destinations with viability, unknown metadata kept as No confirmado, sourced deadlines, WCAG 2.2 AA, and private isolation", async ({
  page,
  browser,
}) => {
  const scenario = await seedComparisonScenario();

  await signUpAndVerify(page, newEmail());

  const ctxRes = await page.request.put("/api/estudiante/contexto", {
    data: {
      institutionId: scenario.originInstitutionId,
      degreeId: scenario.degreeId,
      studyPlanId: scenario.studyPlanId,
      academicYear: "2026-27",
      period: "S1",
      languages: ["Español", "Inglés"],
      originCourseIds: [],
    },
  });
  expect(ctxRes.status()).toBe(201);

  // Add the second destination (unknown period/language) via API with a personal note.
  const interestBRes = await page.request.post("/api/estudiante/destinos", {
    data: {
      destinationInstitutionId: scenario.destUnknownId,
      priority: 2,
      notes: "Revisar idioma de prácticas antes de decidir.",
    },
  });
  expect(interestBRes.status()).toBe(201);
  const interestBPayload = (await interestBRes.json()) as {
    interest: { id: string };
  };

  await page.goto("/estudiante");
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Explorador de destinos" })
    .click();
  await expectPath(page, COMPARISON_PATH);

  // The Explorer (M6-10) lists the whole offer; the bookmark adds the ready
  // destination to «en estudio» right from its card.
  await expect(
    page.getByRole("heading", { level: 1, name: "Explorador de destinos" }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: `Añadir ${scenario.destReadyName} a destinos en estudio`,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: `Quitar ${scenario.destReadyName} de destinos en estudio`,
    }),
  ).toHaveAttribute("aria-pressed", "true");

  // «Solo en estudio» keeps both studied destinations.
  await page.getByRole("link", { name: "Solo en estudio" }).click();
  await expect(page).toHaveURL(/filtro=estudio/);
  const results = page.getByRole("region", { name: /destinos?$/ });
  await expect(results.getByText(scenario.destReadyName)).toBeVisible();
  await expect(results.getByText(scenario.destUnknownName)).toBeVisible();

  // Fixed recommendation disclaimer and zero forbidden academic endorsement words.
  await expect(page.getByText(ANALYSIS_DISCLAIMER)).toBeVisible();

  // The ready destination in detail: honest status, sourced deadline.
  await page
    .locator("a[data-destination-row]", { hasText: scenario.destReadyName })
    .click();
  await expect(page).toHaveURL(/destino=/);
  const detail = page.getByRole("region", { name: scenario.destReadyName });
  await expect(detail.getByText("Sin obstáculos conocidos")).toBeVisible();
  await expect(detail.getByText("Plazo de solicitud general")).toBeVisible();
  await expect(
    detail.getByText("1 de noviembre de 2026 – 20 de diciembre de 2026"),
  ).toBeVisible();
  await expect(
    detail.getByRole("link", { name: /^Ver fuente del plazo/ }),
  ).toHaveAttribute("href", DEADLINE_URL);
  // Every verdict keeps the rule of the centre that backs it, with its quote
  // and source, plus the candidates and the offer's source.
  await expect(
    detail.getByRole("heading", { name: "Normas de tu centro" }),
  ).toBeVisible();
  await expect(
    detail.getByText("Coincidencia de cuatrimestre S1."),
  ).toBeVisible();
  await expect(
    detail.getByRole("link", { name: /^Ver norma de periodo/ }),
  ).toHaveAttribute("href", `${REGISTRY_URL}/norma-periodo`);
  await expect(
    detail.getByRole("link", { name: /^Ver norma de idioma/ }),
  ).toHaveAttribute("href", `${REGISTRY_URL}/norma-idioma`);
  await expect(detail.getByText(/\d+ candidatas? \(/)).toBeVisible();
  await expect(
    detail.getByRole("link", { name: /^Ver fuente de la oferta/ }).first(),
  ).toBeVisible();

  // Unknown metadata stays eligible as «No confirmado», never discarded, and
  // the student's own note is there.
  await page
    .locator("a[data-destination-row]", { hasText: scenario.destUnknownName })
    .click();
  const unknown = page.getByRole("region", { name: scenario.destUnknownName });
  await expect(unknown.getByText("Con datos por confirmar")).toBeVisible();
  await expect(unknown.getByText("No confirmado").first()).toBeVisible();
  await expect(
    unknown.getByText("Revisar idioma de prácticas antes de decidir."),
  ).toBeVisible();

  // Keyboard (M6-10, block 3): arrows move between cards, Enter opens one
  // and takes the focus to its detail.
  const cards = page
    .getByRole("list", { name: "Destinos de la oferta" })
    .locator("a[data-destination-row]");
  await expect(cards).toHaveCount(2);
  await cards.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(cards.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cards.first()).toHaveAttribute("aria-current", "true");
  await expect(page.locator("#detalle")).toBeFocused();

  // The palette finds any destination of the offer and opens its detail.
  await page
    .getByRole("button", { name: /Busca asignatura, destino o sección/ })
    .click();
  const palette = page.getByRole("dialog", { name: "Buscar en tu área" });
  await palette
    .getByRole("combobox", { name: "Buscar asignatura, destino o sección" })
    .fill(scenario.destUnknownName);
  await expect(
    palette.getByRole("option", { name: new RegExp(scenario.destUnknownName) }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(
    page.getByRole("region", { name: scenario.destUnknownName }),
  ).toBeVisible();

  const bodyText = (await page.locator("body").textContent()) ?? "";
  expect(containsForbiddenAcademicTerm(bodyText)).toBe(false);

  await checkAxe(page);

  // On a phone the detail opens in the shared bottom sheet; Escape closes it.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${COMPARISON_PATH}?filtro=estudio`);
  await page
    .locator("a[data-destination-row]", { hasText: scenario.destReadyName })
    .click();
  const sheet = page.getByRole("dialog", { name: scenario.destReadyName });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Sin obstáculos conocidos")).toBeVisible();
  await checkAxe(page);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });

  // Negative actor: another student cannot read Student A's studied destination (403).
  const otherContext = await browser.newContext();
  await attachRandomAuthIp(otherContext);
  const otherPage = await otherContext.newPage();
  try {
    await signUpAndVerify(otherPage, newEmail());
    const foreignRes = await otherPage.request.get(
      `/api/estudiante/destinos/${interestBPayload.interest.id}`,
    );
    expect(foreignRes.status()).toBe(403);
    expect(foreignRes.headers()["cache-control"]).toBe("private, no-store");
  } finally {
    await otherContext.close();
  }
});
