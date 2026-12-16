const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: 1360, height: 830 },
    });
    page.setDefaultTimeout(7500);
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto("http://localhost:3876/");
    await page.waitForSelector(".vy-play");
    await page.waitForTimeout(3600);
    for (let width of [
      1360, 1920, 1100, 1000, 980, 820, 768, 640, 540, 390, 320,
    ]) {
      await page.setViewportSize({ width, height: 830 });
      await page.waitForTimeout(270);
      console.log(
        width,
        await page.evaluate(() => {
          const rect = (s) => document.querySelector(s).getBoundingClientRect();
          const buttons = Array.from(
            document.querySelectorAll(
              ".vy-actions button,.vy-feature-play,.track-row>button:not(.vy-info)",
            ),
          ).filter((e) => e.offsetWidth);
          return {
            buttons: [
              ...new Set(
                buttons.map((e) => [e.offsetWidth, e.offsetHeight].join("x")),
              ),
            ],
            feature: Math.round(rect(".vy-scene").width),
            overflow: ["main", ".vy-player", ".vy-nav"].map((s) => {
              let e = document.querySelector(s);
              return e.scrollWidth - e.clientWidth;
            }),
          };
        }),
      );
      if (width === 1360 || width === 390)
        await page.screenshot({
          path: "docs/" + (width === 390 ? "vy-mobile" : "vy-desktop") + ".jpg",
          quality: 87,
        });
    }
    await page.setViewportSize({ width: 390, height: 830 });
    await page.locator(".vy-settings button").click();
    await page.getByText("Light appearance").click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1100);
    await page.screenshot({ path: "docs/vy-phone.jpg", quality: 86 });
    await page.setViewportSize({ width: 1360, height: 830 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: "docs/vy-light.jpg", quality: 86 });
    await page.setViewportSize({ width: 390, height: 830 });
    await page.getByLabel("Open menu").click();
    await page.locator(".vy-tabs button").nth(2).click();
    await page.locator(".vy-query input").first().fill("Lorde");
    await page.waitForTimeout(1200);
    await page.locator(".vy-query input").first().press("Enter");
    await page.waitForTimeout(1200);
    console.log(page.url());
  } finally {
    await browser.close();
  }
})();
