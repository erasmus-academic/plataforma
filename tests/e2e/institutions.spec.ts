import { grantTeamRole } from "@ea/identity";
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  expectPath,
  newEmail,
  PASSWORD,
  signUpAndVerify,
  test,
  totp,
} from "./helpers.ts";

const path = "/equipo/instituciones";
const citation = "Guía académica ficticia de la institución.";
const sourceUrl = "https://example.test/guia";

async function activateMfa(page: Page) {
  const enableForm = page.getByRole("form", {
    name: "Activar la verificación en dos pasos",
  });
  await enableForm.getByLabel("Contraseña").fill(PASSWORD);
  await enableForm
    .getByRole("button", { name: "Activar verificación en dos pasos" })
    .click();
  const secret = (
    (await page.getByTestId("totp-secret").textContent()) ?? ""
  ).trim();
  await page.getByLabel("Código de 6 dígitos").fill(await totp(secret));
  await page.getByRole("button", { name: "Confirmar y activar" }).click();
  await page.getByRole("button", { name: "Ya los he guardado" }).click();
}

async function create(
  page: Page,
  heading: string,
  values: Record<string, string>,
) {
  await page.getByRole("link", { name: heading, exact: true }).click();
  await expect(
    page.getByRole("heading", { name: heading, level: 1 }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Crear registro" }).click();
  for (const [label, value] of Object.entries(values)) {
    const field = page.getByLabel(label, { exact: true });
    if (await field.evaluate((element) => element.tagName === "SELECT")) {
      await field.selectOption({ label: value });
    } else {
      await field.fill(value);
    }
  }
  await page.getByLabel("URL de la fuente").fill(sourceUrl);
  await page.getByLabel("Cita literal").fill(citation);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("status")).toHaveText("Registro guardado.");
}

test("global team with 2FA can curate sourced institutions and their academic records", async ({
  page,
}) => {
  const email = newEmail();
  await signUpAndVerify(page, email);
  await grantTeamRole({ email });
  await page.goto(path);
  await expectPath(page, "/cuenta/seguridad");
  await activateMfa(page);

  await page.goto("/equipo");
  await page.getByRole("link", { name: "Instituciones" }).click();
  await expectPath(page, path);
  await page.getByRole("link", { name: "Crear registro" }).click();
  await page.getByLabel("Código", { exact: true }).fill("TEST-WEB");
  await page.getByLabel("Nombre").fill("Universidad ficticia");
  await page.getByLabel("País").fill("País ficticio");
  await page.getByLabel("Sitio web").fill("https://example.test");
  await page.getByLabel("URL de la fuente").fill(sourceUrl);
  await page.getByLabel("Cita literal").fill("   ");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator("#institution-form-error")).toBeFocused();
  await expect(page.getByLabel("Nombre")).toHaveValue("Universidad ficticia");

  await page.getByLabel("Cita literal").fill(citation);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("status")).toHaveText("Registro guardado.");
  await expect(
    page.getByRole("link", { name: "Consultar la fuente" }),
  ).toHaveAttribute("href", sourceUrl);

  await page.getByRole("link", { name: "Editar Universidad ficticia" }).click();
  await page.getByLabel("Nombre").fill("Institución ficticia");
  await page.getByLabel("Cita literal").fill("Cita ficticia actualizada.");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(
    page.getByRole("heading", { name: "Institución ficticia" }),
  ).toBeVisible();
  await expect(page.getByText("Cita ficticia actualizada.")).toBeVisible();

  await create(page, "Centros", {
    Institución: "Institución ficticia",
    Nombre: "Centro ficticio",
  });
  await create(page, "Titulaciones", {
    Institución: "Institución ficticia",
    "Centro (opcional)": "Centro ficticio",
    Nombre: "Titulación ficticia",
    "Nivel académico": "Grado ficticio",
  });
  const degree = "Titulación ficticia · Institución ficticia";
  await create(page, "Planes de estudio", {
    Titulación: degree,
    Código: "TEST-PLAN",
    "Vigente desde": "2026-09-01",
  });
  await create(page, "Cohortes de ingreso", {
    "Plan de estudio": `TEST-PLAN · ${degree} · 2026-09-01 · Última versión`,
    "Curso de ingreso": "2026-27",
  });
  await create(page, "Vocabulario", {
    Institución: "Institución ficticia",
    Clave: "TEST-TERM",
    Término: "Término ficticio",
    "Ámbito de uso": "Movilidad ficticia",
    "Vigente desde": "2026-09-01",
  });

  await page
    .getByRole("link", { name: "Planes de estudio", exact: true })
    .click();
  await page.getByRole("link", { name: "Editar TEST-PLAN" }).click();
  await page
    .getByLabel("Cita literal")
    .fill("Cita ficticia de la versión nueva.");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(
    page.getByRole("heading", { name: "TEST-PLAN", exact: true }),
  ).toHaveCount(2);
  await expect(
    page.getByText("Versión anterior", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Cohortes de ingreso" }).click();
  await expect(
    page.getByText(`TEST-PLAN · ${degree} · 2026-09-01 · Versión anterior`),
  ).toBeVisible();
});

test("visitors must sign in to reach institution curation", async ({
  page,
}) => {
  for (const route of [path, `${path}/centros?crear=1`]) {
    await page.goto(route);
    await expectPath(page, "/entrar");
    expect(new URL(page.url()).searchParams.get("siguiente")).toBe(
      route.split("?")[0],
    );
  }
});

test("students are forbidden from the registry and its section forms", async ({
  page,
}) => {
  await signUpAndVerify(page, newEmail());
  for (const route of [path, `${path}/centros?crear=1`]) {
    const response = await page.goto(route);
    expect(response?.status()).toBe(403);
    await expect(
      page.getByRole("heading", { name: "No tienes acceso a esta página" }),
    ).toBeVisible();
  }
});

test("team without 2FA is sent to account security from the registry and its section forms", async ({
  page,
}) => {
  const email = newEmail();
  await signUpAndVerify(page, email);
  await grantTeamRole({ email });
  for (const route of [path, `${path}/centros?crear=1`]) {
    await page.goto(route);
    await expectPath(page, "/cuenta/seguridad");
    await expect(
      page.getByText("Verificación en dos pasos obligatoria"),
    ).toBeVisible();
  }
});
