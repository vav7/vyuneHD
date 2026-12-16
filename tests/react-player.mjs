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
    thumb: "https://lh3.googleusercontent.com/fixture-cover",
  };
  const lines = Array.from({ length: 10 }, (_, i) => ({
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
  const clip = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      const recorder = new MediaRecorder(canvas.captureStream(12), {
        mimeType: "video/webm",
      });
      const data = new Promise(
        (resolve) =>
          (recorder.ondataavailable = async (e) =>
            resolve(Array.from(new Uint8Array(await e.data.arrayBuffer())))),
      );
      recorder.start();
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = "teal";
        ctx.fillRect(0, 0, 300, 150);
        await new Promise((r) => setTimeout(r, 100));
      }
      recorder.stop();
      return data;
    }),
  );
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/mv/resolve")
      return route.fulfill({ json: { videoId: "fixture" } });
    if (path === "/api/video/fixture")
      return route.fulfill({ body: clip, contentType: "video/webm" });
    if (path === "/api/search/page")
      return route.fulfill({
        json: {
          rows: [
            {
              kind: "track",
              track: { ...track, duration: 300, albumId: "wrong" },
            },
            {
              kind: "track",
              track: {
                ...track,
                albumId: "MPREfixture",
                artistIds: ["UCfixture"],
              },
            },
          ],
        },
      });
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
    if (path.startsWith("/fixture-cover"))
      return route.abort("blockedbyclient");
    if (path === "/api/img")
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#123478"/><circle cx="100" cy="100" r="65" fill="#ff9080"/></svg>',
      });
    if (path.startsWith("/api/")) return route.fulfill({ json: {} });
    return route.continue();
  });
  await page.goto(base);
  // Hotlink rejection should recover through the image endpoint.
  await page.waitForFunction(() => {
    const image = document.querySelector(".vy-feature .vy-scene img");
    return image?.naturalWidth > 0 && image.src.includes("/api/img?");
  });

  async function inspectSurface(selector, label) {
    const surface = page.locator(selector).last();
    await surface.waitFor();
    await page.waitForTimeout(480);
    const rect = await surface.boundingBox();
    assert(
      rect &&
        rect.x >= -1 &&
        rect.y >= -1 &&
        rect.x + rect.width <= 1281 &&
        rect.y + rect.height <= 801,
      label + " fits viewport",
    );
    if (process.env.VYUNE_CAPTURES)
      await surface.screenshot({ path: "docs/" + label + ".png" });
  }
  for (const theme of ["dark", "light"]) {
    await page.locator('[aria-label="Settings"]').click();
    if (theme === "light") await page.getByText("Light appearance").click();
    await page.waitForSelector("html[data-vy-theme=" + theme + "]");
    await inspectSurface(".vy-dialog", "settings-" + theme);
    await page.keyboard.press("Escape");
    await page.locator(".vy-dialog").waitFor({ state: "hidden" });
    await page.locator(".track-row").first().hover();
    await page
      .locator('.track-row [aria-label="More options"]')
      .first()
      .click();
    await inspectSurface(".song-menu", "options-" + theme);
    await page.keyboard.press("Escape");
    await page.locator(".song-menu").waitFor({ state: "hidden" });
  }
  await page.locator(".vy-feature").first().click();
  await page.waitForFunction(() => window.__mcAudio.currentTime > 0.12);
  await page.locator('.vy-right button[aria-label="Favorite"]').click();
  await page.locator(".vy-right button[aria-pressed=true]").first().waitFor();
  await page.locator('.vy-info[aria-label="Open full screen player"]').click();
  await page.getByRole("button", { name: "Watch music video" }).waitFor();
  await page.setViewportSize({ width: 320, height: 680 });
  await page.mouse.move(154, 115);
  await page.waitForTimeout(350);
  assert.ok(
    await page.locator(".vy-full > header").evaluate((el) => {
      const [back, mode, tools] = Array.from(el.children, (child) =>
        child.getBoundingClientRect(),
      );
      return (
        back.right <= mode.left &&
        mode.right <= tools.left &&
        tools.right <= innerWidth
      );
    }),
    "stage header fits 320px",
  );
  if (process.env.VYUNE_CAPTURES)
    await page.screenshot({ path: "docs/stage-phone.jpg" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.mouse.move(440, 110);
  await page.getByRole("button", { name: "Enter browser fullscreen" }).click();
  await page.getByRole("button", { name: "Exit browser fullscreen" }).click();
  await page.waitForFunction(() => !document.fullscreenElement);
  await page.mouse.move(550, 110);
  const stream = await page.evaluate(() => window.__mcAudio.currentSrc);
  await page.locator(".view-toggle").getByText("Art", { exact: true }).click();
  await page.locator('[data-view="art"] .vy-poster').waitFor();
  await page.getByRole("button", { name: "Watch music video" }).click();
  await page.waitForSelector('[data-view="mv"] video[data-ready]');
  assert.equal(await page.locator(".vy-poster").isVisible(), false);
  await page.waitForSelector('[data-view="mv"][data-idle="true"]');
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".stage-controls")).opacity ===
      "0",
  );
  await page.mouse.move(600, 250);
  await page
    .locator(".view-toggle")
    .getByText("Lyrics", { exact: true })
    .click();
  assert.equal(await page.evaluate(() => window.__mcAudio.currentSrc), stream);

  await page.waitForSelector('.vy-full[data-idle="true"]');
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".stage-controls")).opacity ===
      "0",
  );
  assert.equal(await page.locator("dialog [data-player-pill]").count(), 0);
  if (process.env.VYUNE_CAPTURES)
    await page.screenshot({ path: "docs/idle-stage.jpg" });
  await page.mouse.move(620, 220);
  await page.waitForSelector('.vy-full[data-idle="false"]');
  await page.locator("dialog .vy-lyrics button").nth(3).click();
  await page.waitForFunction(
    () =>
      window.__mcAudio.currentTime >= 12 && window.__mcAudio.currentTime < 16,
  );
  await page.waitForFunction(
    () =>
      document.querySelector(".vy-lyrics [aria-current=true] [data-held] span")
        ?.style.transform,
  );
  await page.locator('dialog [aria-label="More options"]').click();
  await inspectSurface("dialog .song-menu", "options-stage");
  await page.getByText("Play next", { exact: true }).click({ timeout: 3500 });
  await page.locator('dialog [aria-label="Minimize player"]').click();
  await page.waitForFunction(
    () => !window.__mcAudio.paused && window.__mcAudio.currentTime >= 12,
  );
  assert.equal(
    await page.locator(".mini-credit .song-link").getAttribute("href"),
    "/album/MPREfixture",
  );
  assert.equal(
    await page.locator(".mini-credit .artist-link").getAttribute("href"),
    "/artist/UCfixture",
  );
  await page.locator(".vy-play").click();
  await page.waitForFunction(() => window.__mcAudio.paused);
  await page.locator(".vy-time [role=slider]").first().press("End");
  assert.equal(await page.evaluate(() => window.__mcAudio.currentTime), 45);
  await page.locator(".vy-tabs button").nth(3).click();
  await page.locator("h1").getByText("Favorites").waitFor();
  await page.locator(".track-row").first().waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Playback, favorites, fullscreen MV, timed letters, seeking and pause passed",
  );
} finally {
  await browser.close();
}
