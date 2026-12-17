import { toTtml } from "../server/lyrics/toTtml.ts";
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

  let clip;
  const captions = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/home")
      return route.fulfill({
        json: { global: { tracks: [track] }, charts: { tracks: [track] } },
      });
    if (path === "/api/video/abcdefghijk") return route.fulfill({body:clip, contentType:"video/webm"});
    if (path === "/api/lyrics") {
      const params = new URL(route.request().url()).searchParams;
      if (params.get("videoId") === "abcdefghijk") captions.push([params.get("live"), params.get("source")]);
      const primary = { lines, isWordSynced: true, isSynced: true };
      return route.fulfill({
        json: { primary, isrc:"USABC1234567", available:[{id:"lrclib",label:"LRCLIB",sync:"word"}], ttml: toTtml(primary), status: "ok" },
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
  await page.locator('.vy-full [aria-label="Lyrics options"]').click();
  await page.locator('.vy-full .more-sheet button').filter({hasText:'Lyrics Source'}).click();
  const sources = page.locator('.vy-full .provider-sheet .source-list button');
  await sources.nth(1).waitFor();
  assert.equal(await sources.count(), 2);
  assert.match(await sources.nth(1).textContent(), /LRCLIBword/i);
  await sources.nth(1).click();
  await page.locator('.view-toggle').getByText('Art',{exact:true}).click();
  await page.locator('.vy-full[data-view="art"][data-idle="true"]').waitFor();
  assert.equal(await page.locator('.stage-controls').evaluate(el=>getComputedStyle(el).opacity),'1');
  // A local moving canvas keeps this check independent of signed CDN URLs.
  clip = Buffer.from(await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext("2d");
    const recorder = new MediaRecorder(canvas.captureStream(24), {mimeType:"video/webm"});
    const chunks = [];
    recorder.ondataavailable = event => chunks.push(event.data);
    const done = new Promise(resolve => recorder.onstop = resolve);
    recorder.start();
    for (let i=0; i<24; i++) {
      ctx.fillStyle = i % 2 ? "orange" : "gold";
      ctx.fillRect(0,0,320,180);
      await new Promise(resolve=>setTimeout(resolve,42));
    }
    recorder.stop();
    await done;
    localStorage.clear();
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
  }));
  Object.assign(track,{source:"yt",id:"abcdefghijk",isVideo:true,mvVideoId:"abcdefghijk"});
  await page.reload();
  await page.locator(".feature-action").first().click();
  await page.locator('[aria-label="Open full screen player"]').first().click();
  await page.locator('.vy-full[data-cinema="true"] video').waitFor();
  assert.equal(await page.locator(".view-toggle").count(),0);
  await page.waitForFunction(()=>getComputedStyle(document.querySelector(".vy-full video")).opacity==="1");
  await page.locator('.vy-full [aria-label="Lyrics"]').click();
  await page.locator('.vy-full[data-view="lyrics"] am-lyrics').waitFor();
  await page.waitForFunction(()=>document.querySelector(".vy-full video").clientWidth < innerWidth * .8);
  assert.ok(captions.length && captions.every(([live,source])=>live==="1" && source==="yt"));
  assert.deepEqual(errors, []);
  console.log("Lyrics focus and hidden controls passed");
} finally {
  await browser.close();
}
