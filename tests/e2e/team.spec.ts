import { grantTeamRole, revokeTeamRole } from "@ea/identity";
import { expect } from "@playwright/test";
import {
  expectPath,
  newEmail,
  PASSWORD,
  signIn,
  signOut,
  signUpAndVerify,
  test,
  totp,
} from "./helpers.ts";

// One team member goes through the whole life cycle, so the tests run in order.
test.describe.configure({ mode: "serial" });

const email = newEmail();
let secret = "";

test("a team member must enable two-factor before entering the back-office", async ({
  page,
}) => {
  await signUpAndVerify(page, email);
  // The team role is never self-service: it is granted from the server side.
  await grantTeamRole({ email });

  await page.goto("/equipo");
  await expectPath(page, "/cuenta/seguridad");
  await expect(page).toHaveURL(/\?motivo=equipo$/);
  await expect(page.getByText("El back-office del equipo exige")).toBeVisible();

  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page
    .getByRole("button", { name: "Activar verificación en dos pasos" })
    .click();

  // The QR and the secret as text for manual entry.
  await expect(page.getByAltText(/Código QR/)).toBeVisible();
  secret = ((await page.getByTestId("totp-secret").textContent()) ?? "").trim();
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);

  // A wrong code is rejected and announced.
  await page.getByLabel("Código de 6 dígitos").fill("000000");
  await page.getByRole("button", { name: "Confirmar y activar" }).click();
  await expect(page.locator('[role="alert"][data-slot="alert"]')).toBeFocused();

  await page.getByLabel("Código de 6 dígitos").fill(await totp(secret));
  await page.getByRole("button", { name: "Confirmar y activar" }).click();

  // Backup codes are shown once, with a clear warning.
  await expect(
    page.getByRole("heading", { name: "Guarda estos códigos ahora" }),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Códigos de respaldo" }),
  ).toBeVisible();
  await expect(page.getByRole("listitem")).not.toHaveCount(0);
  await page.getByRole("button", { name: "Ya los he guardado" }).click();

  await page.goto("/equipo");
  await expectPath(page, "/equipo");
  await expect(
    page.getByRole("heading", { name: "Back-office del equipo", level: 1 }),
  ).toBeVisible();
  await signOut(page);
});

test("signing in again asks for the second factor", async ({ page }) => {
  await signIn(page, email, "/entrar?siguiente=/equipo");
  await expectPath(page, "/entrar/verificacion");
  await expect(page).toHaveURL(/\?siguiente=\/equipo$/);

  // A wrong code does not get in.
  await page.getByLabel("Código de 6 dígitos").fill("000000");
  await page.getByRole("button", { name: "Verificar" }).click();
  await expect(page.locator('[role="alert"][data-slot="alert"]')).toBeFocused();
  await expectPath(page, "/entrar/verificacion");

  // The server does not take the same code twice: use the next window.
  await page.getByLabel("Código de 6 dígitos").fill(await totp(secret, 1));
  await page.getByRole("button", { name: "Verificar" }).click();
  await expectPath(page, "/equipo");
  await expect(
    page.getByRole("heading", { name: "Back-office del equipo", level: 1 }),
  ).toBeVisible();

  // The session stays valid, but once the role is revoked the next request
  // is a 403.
  await revokeTeamRole({ email });
  const response = await page.reload();
  expect(response?.status()).toBe(403);
  await expect(
    page.getByRole("heading", { name: "No tienes acceso a esta página" }),
  ).toBeVisible();
});
