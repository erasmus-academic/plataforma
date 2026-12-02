import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { createAiPort, FakeAiAdapter } from "@ea/ai-port";
import { closeDb } from "@ea/db";
import { grantTeamRole } from "@ea/identity";
import { expect, type Page } from "@playwright/test";
import { z } from "zod";
import {
  activateMfa,
  expectPath,
  newEmail,
  signUpAndVerify,
  test,
} from "./helpers.ts";

const COST_PATH = "/equipo/coste";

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

test("a visitor is redirected to sign in when accessing /equipo/coste", async ({
  page,
}) => {
  await page.goto(COST_PATH);
  await expectPath(page, "/entrar");
  expect(new URL(page.url()).searchParams.get("siguiente")).toBe(COST_PATH);
});

test("a signed-in student receives 403 on /equipo/coste", async ({ page }) => {
  await signUpAndVerify(page, newEmail());
  const response = await page.goto(COST_PATH);
  expect(response?.status()).toBe(403);
  await expect(
    page.getByRole("heading", { name: "No tienes acceso a esta página" }),
  ).toBeVisible();
});

test("team without MFA is redirected to security setup on /equipo/coste", async ({
  page,
}) => {
  const email = newEmail();
  await signUpAndVerify(page, email);
  await grantTeamRole({ email });

  await page.goto(COST_PATH);
  await expect(page).toHaveURL(/\/cuenta\/seguridad\?motivo=equipo$/);
});

test("team with MFA inspects /equipo/coste with metrics, runs table, no prompt texts, and WCAG 2.2 AA compliance", async ({
  page,
}) => {
  const secretGuidePhrase = `TEMARIO-CONFIDENCIAL-NO-MOSTRAR-${randomUUID()}`;
  const schema = z.object({
    status: z.enum(["recomendada", "condicional", "sin_evaluar"]),
    quote: z.string().min(1),
  });
  const adapter = new FakeAiAdapter({
    provider: "fake-e2e",
    structuredCostMicroEur: 12_500,
    onGenerateStructured: () => ({
      status: "sin_evaluar",
      quote: "pruebas",
    }),
  });
  const port = createAiPort({
    adapter,
    config: {
      aiEnabled: true,
      monthlyBudgetMicroEur: 1_000_000,
      budgetWarningRatio: 0.8,
    },
  });

  let runHash = "";
  try {
    const request = {
      model: "fake-e2e-v1",
      schemaVersion: `e2e-${randomUUID()}`,
      systemInstruction: "Compara dos guías docentes.",
      taskInstruction: "Devuelve el estado y una cita.",
      documents: [
        {
          kind: "guide" as const,
          label: "Guía sintética E2E",
          content: `Contenidos: ${secretGuidePhrase}.`,
        },
      ],
      outputSchema: schema,
    };
    const first = await port.generateStructured(request);
    const second = await port.generateStructured(request);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) throw new Error("expected synthetic runs ok");
    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(true);
    runHash = first.inputHash.slice(0, 12);
  } finally {
    await closeDb();
  }

  const email = newEmail();
  await signUpAndVerify(page, email);
  await grantTeamRole({ email });
  await page.goto("/cuenta/seguridad");
  await activateMfa(page);

  await page.goto("/equipo");
  await page.getByRole("link", { name: "Coste y uso de IA" }).click();
  await expectPath(page, COST_PATH);

  await expect(
    page.getByRole("heading", { name: "Coste y uso de IA", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Desactivada", { exact: true })).toBeVisible();
  await expect(page.getByText("0,0125 €").first()).toBeVisible();
  await expect(page.getByText("0,00 €").first()).toBeVisible();
  await expect(page.getByText(/50 %/)).toBeVisible();

  // Breakdown and recent runs show provider, model, and truncated hash only.
  await expect(
    page.getByRole("table", { name: "Desglose por operación y modelo" }),
  ).toBeVisible();
  const runsTable = page.getByRole("table", { name: "Ejecuciones recientes" });
  await expect(runsTable).toBeVisible();
  await expect(runsTable.getByText("fake-e2e-v1").first()).toBeVisible();
  await expect(runsTable.getByText(runHash).first()).toBeVisible();

  // Prompt text must never appear anywhere in the rendered page HTML.
  const html = await page.locator("html").evaluate((node) => node.outerHTML);
  expect(html).not.toContain(secretGuidePhrase);

  await checkAxe(page);
});
