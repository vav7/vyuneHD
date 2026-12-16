const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1300, height: 840 },
      serviceWorkers: "block",
      deviceScaleFactor: 0.7,
    });
    const base = process.env.VYUNE_URL || "http://localhost:3876";
    p.setDefaultTimeout(16000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(base);
    const shelf = p.locator(".music-shelf").first();
    await shelf.hover();
    const next = shelf.locator(".edge-controls button").last();
    await next.waitFor();
    const frame = await shelf.locator(".lockup-frame").first().boundingBox(),
      arrow = await next.boundingBox();
    assert.ok(
      Math.abs(frame.y + frame.height / 2 - arrow.y - arrow.height / 2) < 4,
      "arrow vertically centered on artwork",
    );
    await next.click();
    await p.waitForFunction(
      () => document.querySelector(".music-shelf .vy-shelf").scrollLeft > 20,
    );
    await p.goto(base + "/search?q=The%20Weeknd");
    await p.locator(".result-cell .artist-link").first().waitFor();
    await p.waitForTimeout(1100);
    await p.screenshot({ path: "docs/search-results.jpg" });
    const artist = p.locator(".result-cell .artist-link").first();
    const href = await artist.getAttribute("href");
    assert.match(href, /^\/(artist\/|search\?q=)/);
    await artist.click();
    await p.waitForURL(base + href);
    console.log("Artist route", href);
    if (href.startsWith("/artist/")) await p.locator(".artist-title").waitFor();
    assert.deepEqual(errors, []);
    console.log("Shelf and result navigation passed");
  } finally {
    await browser.close();
  }
})();
