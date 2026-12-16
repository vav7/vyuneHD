const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
    });
    const base = process.env.VYUNE_URL || "http://localhost:3876";
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    async function capture(label) {
      await page.waitForTimeout(800);
      await page.waitForFunction(() =>
        [...document.querySelectorAll("main img")]
          .filter((el) => {
            const b = el.getBoundingClientRect();
            return b.left < innerWidth && b.top < innerHeight && b.bottom > 0;
          })
          .every((el) => el.complete && el.naturalWidth > 0),
      );
      const overflow = await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      console.log(label, overflow);
      assert.ok(overflow < 2);
      await page.screenshot({ path: "docs/" + label + ".jpg", quality: 90 });
    }
    await page.goto(base);
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".vy-scene > img:first-child")].filter(
          (el) => el.naturalWidth > 0,
        ).length >= 2,
    );
    await capture("editorial-home");
    await page.goto(base + "/artist/UCERrDZ8oN0U_n9MphMKERcg");
    await page.waitForSelector(".artist-title h1");
    await page.waitForFunction(
      () => document.querySelector(".artist-banner img")?.naturalWidth > 0,
    );
    await capture("editorial-artist");
    await page.locator(".latest").click();
    await page.waitForSelector(".vy-detail .vy-poster img");
    await page.waitForFunction(
      () => document.querySelector(".vy-detail img")?.naturalWidth > 0,
    );
    await capture("editorial-album");
    await page.setViewportSize({ width: 390, height: 844 });
    await capture("editorial-album-mobile");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})();
