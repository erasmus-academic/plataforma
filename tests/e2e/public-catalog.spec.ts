import AxeBuilder from "@axe-core/playwright";
import { closeDb } from "@ea/db";
import { expect, test } from "@playwright/test";
import { seedPublicCatalog } from "../fixtures/public-catalog.ts";

test("a visitor can browse current editions and their original guides", async ({
  page,
}) => {
  const fixture = await seedPublicCatalog().finally(closeDb);
  await page.goto("/");

  for (const [link, heading] of [
    ["Catálogo público", "Catálogo público"],
    [fixture.institutionName, fixture.institutionName],
    [fixture.degreeName, fixture.degreeName],
  ]) {
    await page.getByRole("link", { name: link, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: heading, level: 1, exact: true }),
    ).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      violations.filter(
        ({ impact }) => impact === "serious" || impact === "critical",
      ),
    ).toEqual([]);
  }

  await expect(page).toHaveURL(
    `/catalogo/${fixture.institutionId}/${fixture.degreeId}`,
  );
  const plan = page.getByRole("region", { name: "Plan de estudios PLAN-PUB" });
  await expect(plan.getByRole("listitem")).toHaveCount(2);
  for (const [index, edition] of fixture.editions.entries()) {
    const name = `${edition.code} · ${edition.title}`;
    const item = plan
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name }) });
    await expect(
      item.getByText(index === 0 ? "1,1 ECTS" : "4,35 ECTS", { exact: true }),
    ).toBeVisible();
    await expect(
      item.getByText("Primer semestre", { exact: true }),
    ).toBeVisible();
    await expect(item.getByText("English", { exact: true })).toBeVisible();
    const captureDate = item.locator("time");
    await expect(captureDate).toHaveText(
      index === 0 ? "11 de septiembre de 2026" : "12 de septiembre de 2026",
    );
    await expect(captureDate).toHaveAttribute(
      "datetime",
      edition.capturedAt.toISOString(),
    );
    const original = item.getByRole("link", {
      name: `Consultar la guía original de ${name}`,
    });
    await expect(original).toHaveAttribute("href", edition.sourceUrl);
    await expect(original).toHaveAttribute("rel", "noopener noreferrer");
  }

  const response = await page.request.get(page.url());
  expect(response.ok()).toBe(true);
  const html = await response.text();
  expect(html).toContain(fixture.editions[0].title);
  const dom = await page
    .locator("html")
    .evaluate((element) => element.outerHTML);
  for (const value of fixture.privateStrings) {
    expect(html).not.toContain(value);
    expect(dom).not.toContain(value);
  }
});
