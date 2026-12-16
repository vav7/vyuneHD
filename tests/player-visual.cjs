const label = process.argv[2] === "before" ? "before" : "after";
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const p = await b.newPage({
      viewport: { width: 1350, height: 820 },
      deviceScaleFactor: 0.75,
      serviceWorkers: "block",
    });
    p.setDefaultTimeout(13000);
    p.on("response", async (r) => {
      if (r.url().includes("/api/search/page"))
        console.log(r.status(), r.request().timing().responseStart);
    });
    await p.goto(
      (process.env.VYUNE_URL || "http://localhost:3876") +
        "/search?q=Billie%20Eilish&filter=songs",
    );
    await p.locator(".track-row").first().waitFor();
    await p.locator(".track-row .play-row").first().click();
    await p.waitForFunction(
      () =>
        document.querySelectorAll(".track-row img").length > 0 &&
        Array.from(document.querySelectorAll(".track-row img"))
          .slice(0, 7)
          .every((i) => i.naturalWidth > 0),
    );
    console.log(
      await p
        .locator(".track-row img")
        .first()
        .evaluate((i) => [i.width, i.height, getComputedStyle(i).opacity]),
    );
    await p.waitForTimeout(500);
    await p
      .locator(".vy-player")
      .screenshot({ path: "docs/" + label + "-bar.png" });
    await p.locator(".track-row .vy-more").first().click();
    await p.waitForTimeout(600);
    await p.screenshot({ path: "docs/" + label + "-results.jpg" });
  } finally {
    await b.close();
  }
})();
