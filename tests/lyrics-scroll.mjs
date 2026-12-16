import { toTtml } from "../server/lyrics/toTtml.js";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.VYUNE_URL || "http://localhost:3876";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  const track = {
    id: "test",
    title: "Blue Hour",
    source: "saavn",
    artists: ["Violet Current"],
    duration: 140,
    thumb: null,
  };
  const lines = Array.from({ length: 35 }, (_, i) => ({
    timestamp: i * 4000,
    endtime: (i + 1) * 4000,
    text: [
      {
        text: "Blue ",
        timestamp: i * 4000,
        endtime: i * 4000 + 2400,
      },
      {
        text: "hour " + (i + 1),
        timestamp: i * 4000 + 2400,
        endtime: i * 4000 + 3900,
      },
    ],
    isWordSynced: true,
  }));
  const rate = 8000;
  const wav = Buffer.alloc(44 + rate * 140 * 2);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);

  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/home")
      return route.fulfill({
        json: { global: { tracks: [track] }, charts: { tracks: [track] } },
      });
    if (path === "/api/lyrics") {
      const primary = { lines, isWordSynced: true, isSynced: true };
      return route.fulfill({
        json: { primary, ttml: toTtml(primary), status: "ok" },
      });
    }
    if (path === "/api/stream" || path.startsWith("/api/audio/warm/"))
      return route.fulfill({
        json: { url: base + "/fixture.wav", source: "saavn" },
      });
    return route.fulfill({ json: {} });
  });
  await page.route("**/fixture.wav", (route) => {
    const start = Number(
      route
        .request()
        .headers()
        .range?.match(/bytes=(\d+)/)?.[1] || 0,
    );
    return route.fulfill({
      status: 206,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range":
          "bytes " + start + "-" + (wav.length - 1) + "/" + wav.length,
      },
      body: wav.subarray(start),
      contentType: "audio/wav",
    });
  });
  await page.goto(base);
  await page.locator(".feature-action").first().click();
  await page.waitForFunction(() => window.__mcAudio.currentTime > 0.1);
  await page.locator('[aria-label="Open full screen player"]').first().click();
  await page
    .locator(".view-toggle")
    .getByText("Lyrics", { exact: true })
    .click();
  await page.locator("am-lyrics").waitFor();
  for (const index of [1, 5, 8, 34]) {
    await page.evaluate((i) => (window.__mcAudio.currentTime = i * 4), index);
    await page.waitForFunction(
      (i) => {
        const host = document.querySelector("am-lyrics");
        const root = host?.shadowRoot;
        const line = root?.querySelectorAll(".lyrics-line")[i];
        const viewport = root?.querySelector(".lyrics-container");
        if (
          !host?.autoScroll ||
          !host.autoSnapAfterScroll ||
          !line?.classList.contains("active") ||
          !viewport
        )
          return false;
        const top =
          (line.getBoundingClientRect().top -
            viewport.getBoundingClientRect().top) /
          viewport.clientHeight;
        return (
          top > 0.29 &&
          top < 0.41 &&
          !Array.from(
            root.querySelectorAll("a[href*=github],.download-controls"),
          ).some((el) => el.offsetHeight)
        );
      },
      index,
      { timeout: 3200 },
    );
  }
  assert.deepEqual(errors, []);
  console.log("Lyrics focus and hidden controls passed");
} finally {
  await browser.close();
}
