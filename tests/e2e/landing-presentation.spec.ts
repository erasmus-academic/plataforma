import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test } from "@playwright/test";

const SECTION = "#presentacion";
const VIDEO = "**/images/landing/presentation.mp4";
const TITLE = "De muchas pestañas a una propuesta de asignaturas";
const PLAY = "Reproducir la demostración";
const PAUSE = "Pausar la demostración";
const RESUME = "Reanudar la demostración";
const REPLAY = "Volver a ver la demostración";

const currentTime = (video: Locator) =>
  video.evaluate((element: HTMLVideoElement) => element.currentTime);

test("plays real media once and preserves the result until replay", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("presentation.mp4"))
      requests.push(request.url());
  });
  await page.goto("/");
  const section = page.locator(SECTION);
  const video = section.locator("video");
  await expect(section.getByRole("button", { name: PLAY })).toBeVisible();
  await expect(video).not.toBeInViewport();
  await expect(video).not.toHaveAttribute("src");
  expect(requests).toEqual([]);

  await video.scrollIntoViewIfNeeded();
  await expect.poll(() => currentTime(video)).toBeGreaterThan(0);
  expect(requests.length).toBeGreaterThan(0);
  const pause = section.getByRole("button", { name: PAUSE });
  await pause.focus();
  await page.keyboard.press("Space");
  const resume = section.getByRole("button", { name: RESUME });
  await expect(resume).toBeFocused();
  const pausedTime = await currentTime(video);
  await page.keyboard.press("Enter");
  await expect.poll(() => currentTime(video)).toBeGreaterThan(pausedTime);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(resume).toBeVisible();
  await video.scrollIntoViewIfNeeded();
  await expect(resume).toBeVisible();
  expect(
    await video.evaluate((element: HTMLVideoElement) => element.paused),
  ).toBe(true);

  await resume.click();
  await expect(pause).toBeVisible();
  // Dispatch Chromium's visibility event with the hidden state. OS focus is
  // independent of Playwright's emulated page focus in headless mode.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(resume).toBeVisible();
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(resume).toBeVisible();
  await resume.click();

  const replay = section.getByRole("button", { name: REPLAY });
  await expect(replay).toBeVisible({ timeout: 12_000 });
  expect(await currentTime(video)).toBeCloseTo(8, 1);
  await expect(section.locator("img")).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await video.scrollIntoViewIfNeeded();
  await expect(replay).toBeVisible();
  await replay.focus();
  await page.keyboard.press("Enter");
  await expect(pause).toBeFocused();
  await expect.poll(() => currentTime(video)).toBeLessThan(3);
});

for (const theme of ["light", "dark"] as const) {
  for (const width of [1440, 768, 390, 320]) {
    test(`presentation at ${width}px, ${theme} theme (M6-06 #185)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(
        (mode) => localStorage.setItem("ea-theme", mode),
        theme,
      );
      await page.goto("/#presentacion");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const section = page.locator(SECTION);
      await expect(
        section.getByRole("heading", { name: TITLE, exact: true }),
      ).toBeVisible();
      await expect(section.locator("figcaption")).toContainText(
        "¿puedo proponer 5 ECTS de destino por 6 de origen?",
      );
      await expect(
        section.getByRole("link", { name: "Ver el recorrido completo" }),
      ).toHaveAttribute("href", "#recorrido");
      const video = section.locator("video");
      await video.scrollIntoViewIfNeeded();
      await expect(section.getByRole("button", { name: PLAY })).toBeVisible();
      await expect(video).not.toHaveAttribute("src");
      await expect
        .poll(() =>
          section
            .locator("img")
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBe(1280);
      const bounds = await section.evaluate((element) => {
        const media = element.querySelector("video")?.getBoundingClientRect();
        return {
          viewport: window.innerWidth,
          contentWidth: document.documentElement.scrollWidth,
          mediaWidth: media?.width ?? 0,
          mediaRight: media?.right ?? 0,
        };
      });
      expect(bounds.contentWidth).toBeLessThanOrEqual(bounds.viewport);
      expect(bounds.mediaRight).toBeLessThanOrEqual(bounds.viewport);
      expect(bounds.mediaWidth).toBeGreaterThan(
        width >= 1024 ? 760 : width - 72,
      );
      expect(
        (await new AxeBuilder({ page }).include(SECTION).analyze()).violations,
      ).toEqual([]);
    });
  }
}

test.describe("touch with motion enabled", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("starts only when tapped on a small screen", async ({ page }) => {
    await page.goto("/");
    const section = page.locator(SECTION);
    const video = section.locator("video");
    await video.scrollIntoViewIfNeeded();
    const play = section.getByRole("button", { name: PLAY });
    await expect(play).toBeInViewport();
    await expect(video).not.toHaveAttribute("src");
    await play.tap();
    await expect.poll(() => currentTime(video)).toBeGreaterThan(0);
    await section.getByRole("button", { name: PAUSE }).tap();
    await expect(section.getByRole("button", { name: RESUME })).toBeVisible();
  });
});

test("keeps the caption and poster when video loading fails", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(VIDEO, (route) => route.abort());
  await page.goto("/");
  const section = page.locator(SECTION);
  await section.getByRole("button", { name: PLAY }).click();
  await expect(section.getByRole("status")).toHaveText(
    "El vídeo no está disponible.",
  );
  await expect(section.locator("img")).toBeVisible();
  await expect(section.locator("figcaption")).toContainText(
    "Maqueta con datos ficticios.",
  );
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("shows the example and the link without a player control", async ({
    page,
  }) => {
    await page.goto("/#presentacion");
    const section = page.locator(SECTION);
    await expect(
      section.getByRole("heading", { name: TITLE, exact: true }),
    ).toBeVisible();
    await expect(section.locator("img")).toBeVisible();
    await expect(section.locator("figcaption")).toContainText("Mis propuestas");
    await expect(section.getByRole("button")).toHaveCount(0);
    await section
      .getByRole("link", { name: "Ver el recorrido completo" })
      .click();
    await expect(page).toHaveURL(/#recorrido$/);
  });
});
