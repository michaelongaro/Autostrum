import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test("published genres and songs are reachable without JavaScript", async ({
  page,
  request,
}) => {
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBeTruthy();
  const xml = await sitemap.text();
  const genreUrl =
    /<loc>(https:\/\/www\.autostrum\.com\/search\/filters\?genre=[^<]+)<\/loc>/.exec(
      xml,
    )?.[1];
  expect(
    genreUrl,
    "Requires a published tab in a recognized genre",
  ).toBeTruthy();
  const { pathname, search, searchParams } = new URL(genreUrl!);

  await page.goto("/");
  expect(
    await page.locator('script[type="application/ld+json"]').textContent(),
  ).toContain('"@type":"WebSite"');
  await page.locator(`a[href="${pathname}${search}"]`).click();
  await expect(page.locator("h1")).toHaveText(
    `${searchParams.get("genre")} Guitar Tabs`,
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    genreUrl!,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /^index,/,
  );

  const song = page.locator('[data-search-grid] a[href^="/tab/"]').first();
  await expect(song).toBeVisible();
  const path = await song.getAttribute("href");
  await song.click();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.autostrum.com" + path,
  );
  const breadcrumbs = await page
    .locator('script[type="application/ld+json"]')
    .textContent();
  expect(JSON.parse(breadcrumbs!)).toMatchObject({
    "@type": "BreadcrumbList",
    itemListElement: expect.arrayContaining([
      expect.objectContaining({ item: "https://www.autostrum.com" + path }),
    ]),
  });
});

test("custom search results stay out of the index", async ({ page }) => {
  await page.goto("/search/filters?genre=Rock&search=sample");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, follow",
  );
});

test("Explore links to published tabs before hydration", async ({ page }) => {
  await page.goto("/explore");
  await expect(page.getByText("Recently Added", { exact: true })).toBeVisible();
  await expect(page.locator('a[href^="/tab/"]').first()).toBeVisible();
});

test("practice tools have visible headings and their own canonical URLs", async ({
  page,
}) => {
  await page.goto("/tools");
  const tools = await page
    .locator('a[href^="/tools/"], a[href="/tuner"]')
    .evaluateAll((links) =>
      Array.from(new Set(links.map((link) => link.getAttribute("href")))),
    );
  expect(tools).toHaveLength(6);
  for (const path of tools) {
    await page.goto(path!);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://www.autostrum.com" + path,
    );
  }
});
