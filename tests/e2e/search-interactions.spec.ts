import { expect, test } from "@playwright/test";
import {
  clerk,
  clerkSetup,
  setupClerkTestingToken,
} from "@clerk/testing/playwright";

test.beforeAll(async () => {
  await clerkSetup();
});

test.describe("mobile search", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("taps and keyboard submissions dismiss the dialog on unchanged paths", async ({
    page,
  }) => {
    await setupClerkTestingToken({ page });
    await page.goto("/search/filters");
    await clerk.loaded({ page });

    for (const { query, keyboard } of [
      { query: "", keyboard: false },
      { query: "wonderwall", keyboard: false },
      { query: "wonderwall", keyboard: false },
      { query: "blackbird", keyboard: true },
      { query: "", keyboard: false },
    ]) {
      await page.getByRole("button", { name: "Search", exact: true }).tap();
      const dialog = page.getByRole("dialog");
      const input = dialog.getByRole("textbox");
      const submit = dialog.getByRole("button", { name: "Submit search" });
      await input.fill(query);

      const target = await submit.boundingBox();
      expect(target!.width).toBeGreaterThanOrEqual(44);
      expect(target!.height).toBeGreaterThanOrEqual(44);
      if (keyboard) await input.press("Enter");
      else await submit.tap();

      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === "/search/filters" &&
          (url.searchParams.get("search") ?? "") === query,
      );
    }

    await page.getByRole("button", { name: "Search", exact: true }).tap();
    const dialog = page.getByRole("dialog");
    const suggestion = dialog.locator('a[href^="/tab/"]').first();
    await expect(suggestion).toBeVisible();
    const destination = await suggestion.getAttribute("href");
    await suggestion.tap();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL((url) => url.pathname === destination);
  });
});

for (const width of [390, 1440]) {
  test.describe(`${width}px saved layout`, () => {
    test.use({
      viewport: { width, height: 900 },
      reducedMotion: "no-preference",
    });

    test("restoring table layout never flashes a grid or animates the toggle", async ({
      page,
    }) => {
      await setupClerkTestingToken({ page });
      await page.addInitScript(() => {
        if (localStorage.getItem("autostrum-layout") === null) {
          localStorage.setItem("autostrum-layout", JSON.stringify("table"));
        }
        const frames: string[] = [];
        const toggleTransitions: string[] = [];
        Object.assign(window, {
          searchLayoutFrames: frames,
          searchLayoutToggleTransitions: toggleTransitions,
        });
        document.addEventListener(
          "transitionrun",
          (event) => {
            if (
              event.propertyName === "clip-path" &&
              event.target instanceof Element &&
              event.target.closest("[data-search-layout-toggle]")
            ) {
              toggleTransitions.push(event.propertyName);
            }
          },
          true,
        );
        function recordFrame() {
          const results = document.querySelector<HTMLElement>(
            "[data-search-layout]",
          );
          if (
            results &&
            getComputedStyle(results).visibility === "visible" &&
            results.getBoundingClientRect().height > 0
          ) {
            const layout = results.dataset.searchLayout!;
            if (frames.at(-1) !== layout) frames.push(layout);
          }
          requestAnimationFrame(recordFrame);
        }
        requestAnimationFrame(recordFrame);
      });

      let releaseScripts!: () => void;
      const scriptsReady = new Promise<void>((resolve) => {
        releaseScripts = resolve;
      });
      await page.route("**/_next/static/chunks/**", async (route) => {
        if (route.request().resourceType() === "script") await scriptsReady;
        await route.continue();
      });

      try {
        await page.goto("/search/filters", { waitUntil: "commit" });
        const serverGrid = page.locator("[data-search-grid]");
        await serverGrid.waitFor({ state: "attached" });
        // Preserve the SEO improvement while keeping the wrong layout offscreen.
        expect(
          await serverGrid.locator('a[href^="/tab/"]').count(),
        ).toBeGreaterThan(0);
        await expect(serverGrid).toBeHidden();
      } finally {
        releaseScripts();
        await page.unrouteAll({ behavior: "wait" });
      }

      const results = page.locator('[data-search-layout="table"]');
      const frames = () =>
        page.evaluate(
          () =>
            (window as Window & { searchLayoutFrames?: string[] })
              .searchLayoutFrames,
        );
      const toggleTransitions = () =>
        page.evaluate(async () => {
          // Let the browser start transitions after committing the saved value.
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          return (
            window as Window & { searchLayoutToggleTransitions?: string[] }
          ).searchLayoutToggleTransitions;
        });
      await expect(results).toBeVisible();
      await expect.poll(frames).toEqual(["table"]);
      expect(await toggleTransitions()).toEqual([]);
      await page.reload();
      await expect(results).toBeVisible();
      await expect.poll(frames).toEqual(["table"]);
      expect(await toggleTransitions()).toEqual([]);

      await page.goto("/tools");
      await clerk.loaded({ page });
      if (width < 1024) {
        await page.getByRole("button", { name: "Search", exact: true }).click();
      }
      await page.getByRole("button", { name: "Submit search" }).click();
      await expect(page).toHaveURL(/\/search\/filters$/);
      await expect(results).toBeVisible();
      await expect.poll(frames).toEqual(["table"]);
      expect(await toggleTransitions()).toEqual([]);

      const grid = page.getByRole("button", {
        name: "Grid view",
        exact: true,
      });
      await grid.click();
      await expect(page.locator('[data-search-layout="grid"]')).toBeVisible();
      await expect(grid).toHaveAttribute("aria-pressed", "true");
      await expect.poll(toggleTransitions).toContain("clip-path");
      await expect
        .poll(() =>
          page.evaluate(() => localStorage.getItem("autostrum-layout")),
        )
        .toBe('"grid"');
      await page.reload();
      await expect(page.locator('[data-search-layout="grid"]')).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Grid view", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(await toggleTransitions()).toEqual([]);
    });
  });
}
