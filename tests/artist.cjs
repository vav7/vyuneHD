const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
  });
  const base = process.env.VYUNE_URL || "http://localhost:3876";
  const id = "UCERrDZ8oN0U_n9MphMKERcg";
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const response = await page.request.get(base + "/api/artist?id=" + id);
    assert.ok(response.ok());
    const artist = await response.json();
    let resume;
    const waitForCatalogue = new Promise((resolve) => {
      resume = resolve;
    });
    await page.route("**/api/artist?*", async (route) => {
      if (new URL(route.request().url()).searchParams.has("preview")) {
        return route.fulfill({
          json: {
            ...artist,
            preview: true,
            discography: artist.discography.slice(0, 2),
          },
        });
      }
      await waitForCatalogue;
      return route.fulfill({ json: artist });
    });
    await page.goto(base + "/artist/" + id);
    await page.waitForSelector(".mc-frame > .ambient canvas[data-ready]");
    await page.waitForSelector(".artist-songs .track-row");
    assert.equal(
      await page.locator(".artist-credit h1").textContent(),
      artist.name,
    );
    resume();
    await page.waitForFunction(
      () =>
        document.querySelectorAll(
          ".music-shelf[data-artists=false] .shelf-item",
        ).length > 2,
    );
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [320, 680],
    ]) {
      await page.setViewportSize({ width, height });
      if (width === 1440 && process.env.VYUNE_MOTION)
        await page.waitForSelector("#artist-plane video[data-ready]");
      await page.waitForTimeout(width === 1440 ? 900 : 300);
      await page.waitForFunction(
        () => document.querySelector("#artist-plane img, .artist-banner img")?.naturalWidth > 0,
      );
      const overflow = await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      assert.ok(overflow < 2, "artist overflow " + overflow + " at " + width);
      console.log(
        width,
        await page
          .locator("#artist-plane img, .artist-banner img")
          .evaluate((el) => [el.naturalWidth, el.naturalHeight]),
        "video",
        await page.locator("#artist-plane video[data-ready]").count(),
      );
      if (process.env.VYUNE_CAPTURES)
        await page.screenshot({
          path: "docs/artist-wash-" + width + ".jpg",
          quality: 90,
        });
    }
    assert.deepEqual(errors, []);
    console.log(
      "Artist preview, catalogue expansion, backdrop and viewport checks passed.",
    );
  } finally {
    await browser.close();
  }
})();
