import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { expectPath, newEmail, signUpAndVerify, test } from "./helpers.ts";

// Student home, block 1 (M6-04): headline and next step for a new account.
// The states with destinations and analyses are covered by the unit tests of
// _home/hero.ts and the seed:demo integration test.

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target.join(" ")),
    })),
  ).toEqual([]);
}

test.describe("student home, block 1 (M6-04)", () => {
  test("a new account is told to start with its context, in light and dark", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpAndVerify(page, newEmail());

    await expect(
      page.getByRole("heading", {
        name: "Empieza por tu contexto académico.",
        level: 1,
      }),
    ).toBeVisible();
    const step = page.getByRole("complementary", {
      name: "Completa tu contexto académico",
    });
    await expect(step.getByText("Próximo paso")).toBeVisible();
    await expectNoAxeViolations(page);

    // Reload in dark mode so axe never samples colours mid-transition.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await expect(step).toBeVisible();
    await expectNoAxeViolations(page);

    await step.getByRole("link", { name: "Completar contexto" }).click();
    await expectPath(page, "/estudiante/contexto");
  });

  test("on a phone the next step follows the headline", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpAndVerify(page, newEmail());

    const headline = page.getByRole("heading", { level: 1 });
    const step = page.getByRole("complementary", {
      name: "Completa tu contexto académico",
    });
    await expect(headline).toBeVisible();
    const headlineBox = await headline.boundingBox();
    const stepBox = await step.boundingBox();
    expect(stepBox?.y ?? 0).toBeGreaterThan(headlineBox?.y ?? 0);
    await expectNoAxeViolations(page);
  });
});
