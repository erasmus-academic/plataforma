import { expect } from "@playwright/test";
import {
  expectPath,
  newEmail,
  PASSWORD,
  signIn,
  signOut,
  signUp,
  signUpAndVerify,
  test,
  verificationLinkFor,
} from "./helpers.ts";

test("a visitor is sent to sign-in from the protected areas", async ({
  page,
}) => {
  await page.goto("/estudiante");
  await expect(page).toHaveURL(/\/entrar\?siguiente=%2Festudiante$/);
  await page.goto("/equipo");
  await expect(page).toHaveURL(/\/entrar\?siguiente=%2Fequipo$/);
  await page.goto("/cuenta/seguridad");
  await expect(page).toHaveURL(/\/entrar\?siguiente=%2Fcuenta%2Fseguridad$/);
});

test("sign-up, email link and sign-out", async ({ page }) => {
  const email = newEmail();
  await signUpAndVerify(page, email);
  await expect(
    page.getByRole("heading", { name: "Tu espacio", level: 1 }),
  ).toBeVisible();
  await signOut(page);
  // The session is really gone.
  await page.goto("/estudiante");
  await expect(page).toHaveURL(/\/entrar\?siguiente=%2Festudiante$/);

  await signIn(page, email);
  await expectPath(page, "/estudiante");
});

test("an unverified user cannot sign in, with a generic message", async ({
  page,
}) => {
  const email = newEmail();
  await signUp(page, email);
  await verificationLinkFor(email); // the email exists, but it is not opened

  await signIn(page, email);
  const alert = page.locator('[role="alert"][data-slot="alert"]');
  await expect(alert).toContainText("No hemos podido iniciar sesión");
  await expect(alert).not.toContainText(/verific|existe|registrad/i);
  await expectPath(page, "/entrar");
  await expect(alert).toBeFocused();

  // A wrong password and an unknown email give the very same message.
  const message = (await alert.textContent()) ?? "";
  await page.getByLabel("Contraseña").fill(`${PASSWORD} wrong`);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(alert).toHaveText(message);
  await page.getByLabel("Correo electrónico").fill(newEmail());
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(alert).toHaveText(message);
});

test("a student gets 403 in the team area", async ({ page }) => {
  await signUpAndVerify(page, newEmail());
  const response = await page.goto("/equipo");
  expect(response?.status()).toBe(403);
  await expect(
    page.getByRole("heading", { name: "No tienes acceso a esta página" }),
  ).toBeVisible();
});

test("the sign-in form reports empty fields accessibly", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByRole("button", { name: "Entrar" }).click();
  const alert = page.locator('[role="alert"][data-slot="alert"]');
  await expect(alert).toBeFocused();
  await expect(page.getByLabel("Correo electrónico")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(
    page.getByLabel("Correo electrónico"),
  ).toHaveAccessibleDescription("Escribe tu correo electrónico.");
});

test("an external ?siguiente= is ignored after sign-in", async ({ page }) => {
  const email = newEmail();
  await signUpAndVerify(page, email);
  await signOut(page);

  await signIn(page, email, "/entrar?siguiente=//evil.example");
  await expectPath(page, "/estudiante");
  await signOut(page);

  await signIn(page, email, "/entrar?siguiente=https://evil.example/x");
  await expectPath(page, "/estudiante");
  await signOut(page);

  // A local path is honored.
  await signIn(page, email, "/entrar?siguiente=/cuenta/seguridad");
  await expectPath(page, "/cuenta/seguridad");
});
