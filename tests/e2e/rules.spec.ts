import AxeBuilder from "@axe-core/playwright";
import { grantTeamRole } from "@ea/identity";
import { saveEntry } from "@ea/institutions";
import { expect, type Page } from "@playwright/test";
import {
  activateMfa,
  expectPath,
  newEmail,
  signUpAndVerify,
  test,
} from "./helpers.ts";

const path = "/equipo/normas";
const institution = "Institución ficticia de normas";
const sourceUrl = "https://example.test/rules#section";
const quote = "Cita literal ficticia de la primera versión.";
const followingQuote = "Cita literal ficticia de la versión siguiente.";

async function checkAccessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.filter(
      ({ impact }) => impact === "serious" || impact === "critical",
    ),
  ).toEqual([]);
}

test("global team with 2FA can curate and publish sourced rules", async ({
  page,
}) => {
  const result = await saveEntry(
    "institution",
    null,
    {
      code: "RULES-E2E",
      country: "País ficticio",
      name: institution,
      sourceQuote: quote,
      sourceUrl,
      website: "https://example.test",
    },
    "synthetic-team-id",
  );
  expect(result.ok).toBe(true);
  const email = newEmail();
  await signUpAndVerify(page, email);
  await grantTeamRole({ email });
  await page.goto("/cuenta/seguridad");
  await activateMfa(page);

  await page.goto("/equipo");
  await page.getByRole("link", { name: "Normas" }).click();
  await expectPath(page, path);
  await page.getByRole("link", { name: "Crear norma" }).click();
  await expect(page.getByRole("form", { name: "Crear norma" })).toBeVisible();
  await checkAccessibility(page);
  await page
    .getByLabel("Institución", { exact: true })
    .selectOption({ label: institution });
  await page.getByLabel("Tipo de norma").selectOption("minimum_load");
  await page.getByLabel("Vigente desde").fill("2030-09-01");
  await page.getByLabel("Vigente hasta (opcional)").fill("2031-06-30");
  await page.getByLabel("URL de la fuente").fill(sourceUrl);
  await page.getByLabel("Cita literal").fill("   ");
  const parameters = page.getByLabel("Parámetros (JSON)");
  await parameters.fill(
    '{"mode":"fraction","numerator":"2","denominator":"3"}',
  );
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator("#rule-form-error")).toBeFocused();
  await expect(parameters).toHaveValue(
    '{"mode":"fraction","numerator":"2","denominator":"3"}',
  );

  await page.getByLabel("Cita literal").fill(quote);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("status")).toHaveText("Norma guardada.");
  await expect(page.getByText("Borrador", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Del 2030-09-01 al 2031-06-30, ambos incluidos"),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Consultar la fuente" }),
  ).toHaveAttribute("href", sourceUrl);

  await page
    .getByRole("link", {
      name: "Crear nueva versión de Carga mínima de la propuesta",
    })
    .click();
  await expect(page.getByLabel("Institución", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Tipo de norma")).toBeDisabled();
  await page.getByLabel("Estado").selectOption("published");
  await page.getByLabel("Cita literal").fill(followingQuote);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("status")).toHaveText("Norma guardada.");
  await expect(
    page.getByText("Versión anterior", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Publicada", { exact: true })).toBeVisible();
  await expect(page.getByText(quote)).toBeVisible();
  await expect(page.getByText(followingQuote)).toBeVisible();
  await checkAccessibility(page);

  await page
    .getByLabel("Institución", { exact: true })
    .selectOption({ label: institution });
  await page.getByLabel("Ámbito").selectOption("studyPlanId");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(
    page.getByText("No hay normas para los filtros seleccionados."),
  ).toBeVisible();
  await expect(page.getByText(quote)).toHaveCount(0);
});

test("visitors must sign in to reach rule curation", async ({ page }) => {
  await page.goto(`${path}?crear=1`);
  await expectPath(page, "/entrar");
  expect(new URL(page.url()).searchParams.get("siguiente")).toBe(path);
});

test("students are forbidden from rule curation", async ({ page }) => {
  await signUpAndVerify(page, newEmail());
  const response = await page.goto(`${path}?crear=1`);
  expect(response?.status()).toBe(403);
  await expect(
    page.getByRole("heading", { name: "No tienes acceso a esta página" }),
  ).toBeVisible();
});

test("team without 2FA is sent to account security from rule curation", async ({
  page,
}) => {
  const email = newEmail();
  await signUpAndVerify(page, email);
  await grantTeamRole({ email });
  await page.goto(`${path}?crear=1`);
  await expectPath(page, "/cuenta/seguridad");
  await expect(
    page.getByText("Verificación en dos pasos obligatoria"),
  ).toBeVisible();
});
