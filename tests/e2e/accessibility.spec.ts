import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { newEmail, signUpAndVerify, test } from "./helpers.ts";

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => n.target.join(" ")),
    }));
}

for (const path of [
  "/",
  "/entrar",
  "/registro",
  "/recuperar-contrasena",
  "/restablecer-contrasena",
  "/cuenta/eliminada",
]) {
  test(`no serious accessibility violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test("no serious accessibility violations when signed in", async ({ page }) => {
  await signUpAndVerify(page, newEmail());
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await page.goto("/cuenta/seguridad");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});
