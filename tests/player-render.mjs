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
    duration: 45,
    thumb: base + "/cover.svg",
  };
  const lines = Array.from({ length: 160 }, (_, i) => ({
    timestamp: i * 1000,
    endtime: (i + 1) * 4000,
    text: [
      {
        text: "Line number " + (i + 1),
        timestamp: i * 4000,
        endtime: i * 4000 + 3900,
      },
    ],
    isWordSynced: true,
  }));
  const rate = 8000;
  const wav = Buffer.alloc(44 + rate * 45 * 2);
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
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/home")
      return route.fulfill({
        json: { global: { tracks: [track] }, charts: { tracks: [track] } },
      });
    if (path === "/api/saavn/stream")
      return route.fulfill({
        json: { url: base + "/fixture.wav", source: "saavn" },
      });
    if (path === "/fixture.wav") {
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
    }
    if (path === "/api/lyrics")
      return route.fulfill({
        json: {
          status: "ok",
          primary: { lines, isWordSynced: true, isSynced: true },
        },
      });
    if (path === "/cover.svg" || path === "/api/img")
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#123478"/><circle cx="100" cy="100" r="65" fill="#ff9080"/></svg>',
      });
    if (path.startsWith("/api/")) return route.fulfill({ json: {} });
    return route.continue();
  });

  await page.goto(base);
  await page.locator(".vy-feature").first().click();
  await page.waitForFunction(() => window.__mcAudio.currentTime > 0.2);
  async function sample(label) {
    console.log(
      label,
      await page.evaluate(async () => {
        const start = performance.now();
        let n = 0;
        const target = document.querySelector("main");
        while (performance.now() - start < 2200) {
          await new Promise(requestAnimationFrame);
          n++;
          if (!document.querySelector("dialog[open]")) target.scrollTop += 5;
        }
        return {
          fps: Math.round((n * 1000) / (performance.now() - start)),
          glass: document.querySelectorAll("[data-glass-ready]").length,
          canvas: document.querySelectorAll("canvas").length,
        };
      }),
    );
  }
  await sample("library");
  await page.locator('.vy-info[aria-label="Open full screen player"]').click();
  await page.locator("dialog .vy-lyrics button").first().waitFor();
  await sample("lyrics");
} finally {
  await browser.close();
}
