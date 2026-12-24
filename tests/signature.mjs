import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const out = process.env.VYUNE_BENCH_ARTIFACTS || "signature-results";
await mkdir(out, { recursive: true });
const board = process.argv.includes("--board");
if (board)
  await (await import("../web/build.ts")).buildFrontend({ production: false });
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    return new Response(
      Bun.file("dist" + (path === "/" ? "/index.html" : path)),
    );
  },
});
const base = server.url.origin;
const browser = await chromium.launch({ channel: "chrome" });
const { gpu } = await (
  await browser.newBrowserCDPSession()
).send("SystemInfo.getInfo");
console.log(gpu.auxAttributes.glRenderer, gpu.featureStatus.gpu_compositing);
const tracks = [
  "Blue Hour",
  "Halation",
  "Soft Focus",
  "Orchard",
  "Daylight",
  "Mirage",
  "Coastline",
  "Dusk",
].map((title, i) => ({
  id: "demo-" + i,
  title,
  artists: [["Violet Current", "Clove", "June West", "Eider"][i % 4]],
  album: title,
  duration: 45,
  source: "saavn",
  thumb: base + "/art/" + i + ".svg",
}));
function art(i) {
  const [a, b, c] = [
    ["161939", "fa8263", "ffdf99"],
    ["631633", "ff7140", "ffdabc"],
    ["10383a", "7de3b8", "fffabc"],
    ["482667", "e882fa", "feb7ca"],
    ["bd5236", "fcec9b", "fff"],
    ["152851", "81bdfa", "fff"],
    ["183821", "babe44", "fff"],
    ["341627", "a04560", "fff"],
  ][i % 8];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="960" viewBox="0 0 960 960"><defs><linearGradient id="sky" x2=".2" y2=".78"><stop stop-color="#${a}"/><stop offset="1" stop-color="#${b}"/></linearGradient></defs><rect width="960" height="960" fill="url(#sky)"/><circle cx="${585 - i * 37}" cy="420" r="${165 + i * 11}" fill="#${c}"/>${Array.from({ length: 20 }, (_, j) => `<path d="M0 ${500 + j * 24} Q250 ${300 + j * 36 + i * 45} 480 ${550 + j * 17} T960 ${470 + j * 27} V960H0" fill="#${a}" opacity=".23"/>`).join("")}</svg>`;
}
try {
  if (board) {
    const page = await browser.newPage({
      viewport: { width: 1300, height: 820 },
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (e) => {
      console.error(e);
      errors.push(e.message);
    });
    await page.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== base) return r.abort();
      return url.pathname.startsWith("/api/")
        ? r.fulfill({ json: {} })
        : r.continue();
    });
    page.on("console", (m) => {
      if (m.text().includes("failed to compile")) errors.push(m.text());
    });
    await page.goto(base + "/?board");
    const sample = page.getByRole("region", { name: "Hybrid" });
    await sample.waitFor();
    page.on("console", (m) => {
      if (m.type() === "warning" || m.type() === "error")
        console.error(m.text().slice(0, 200));
    });
    for (const scene of ["Midnight", "Daylight", "Vivid"]) {
      await page.getByText(scene, { exact: true }).click();
      await page.waitForTimeout(450);
      await page.screenshot({ path: out + "/" + scene + ".png" });
    }
    await sample.locator(".vy-play[data-glass-ready]").waitFor();
    for (const name of ["Hybrid", "Liquid"]) {
      const group = page.getByRole("region", { name });
      const play = group.locator(".vy-play");
      await play.click({ clickCount: 4 });
      assert.equal(await play.getAttribute("aria-label"), "Play");
      await group.getByText("Lyrics", { exact: true }).click();
      assert.equal(
        await group
          .getByRole("button", { name: "Lyrics" })
          .getAttribute("aria-pressed"),
        "true",
      );
      const range = group.getByRole("slider");
      await range.press("ArrowRight");
      assert.equal(await range.inputValue(), "47");
      const box = await range.boundingBox();
      await page.mouse.move(box.x + box.width * 0.47, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, {
        steps: 8,
      });
      await page.screenshot({ path: out + "/" + name + "-drag.png" });
      await page.mouse.up();
      assert.ok(Number(await range.inputValue()) > 70);
      await group.getByRole("searchbox").fill("Echo");
      const trigger = group.getByRole("button", { name: "Options" });
      await trigger.click();
      await page.getByRole("menu").waitFor();
      await page.waitForTimeout(300);
      await page.screenshot({ path: out + "/" + name + "-menu.png" });
      await page.keyboard.press("Escape");
      await page.getByRole("menu").waitFor({ state: "hidden" });
      assert.ok(await trigger.evaluate((t) => t === document.activeElement));
      const toggle = group.getByRole("switch");
      await toggle.press("Space");
      assert.ok(await toggle.isChecked());
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => localStorage.setItem("vy-opaque", "true"));
    await page.reload();
    await sample.waitFor();
    await sample.locator(".vy-play").click();
    assert.equal(await page.locator("html[data-opaque]").count(), 1);
    assert.equal(await sample.locator(".vy-play canvas").count(), 0);
    await page.screenshot({ path: out + "/reduced.png" });
    assert.deepEqual(errors, []);
    console.log("Board passed");
  } else
    matrix: for (const [width, height] of [
      [1440, 900],
      [1366, 768],
      [1920, 1080],
    ])
      for (const scale of [1, 1.25])
        for (const theme of ["dark", "light"]) {
          const page = await browser.newPage({
            viewport: { width, height },
            deviceScaleFactor: scale,
            serviceWorkers: "block",
            colorScheme: theme,
          });
          page.setDefaultTimeout(10000);
          const errors = [];
          page.on("pageerror", (e) => {
            console.error(e.stack);
            errors.push(e.message);
          });
          page.on("console", (m) => {
            if (m.type() === "error") console.error(m.text());
          });
          await page.addInitScript(
            ({ theme, tracks }) => {
              localStorage.setItem("vy-theme", theme);
              localStorage.setItem("vy-view", "art");
              localStorage.setItem("vy-sound", "off");
              localStorage.setItem(
                "mc-player",
                JSON.stringify({ queue: tracks, index: 0, autoDj: false }),
              );
            },
            { theme, tracks },
          );
          await page.route("**/*", (route) => {
            const u = new URL(route.request().url());
            if (u.origin !== base) return route.abort();
            if (u.pathname.startsWith("/art/") || u.pathname === "/api/img")
              return route.fulfill({
                contentType: "image/svg+xml",
                body: art(
                  Number(
                    decodeURIComponent(u.href).match(/art\/(\d)/)?.[1] || 0,
                  ),
                ),
              });
            if (u.pathname.startsWith("/api/"))
              return route.fulfill({
                json:
                  u.pathname === "/api/home"
                    ? {
                        global: { tracks },
                        newReleases: tracks.map((t) => ({
                          ...t,
                          subtitle: t.artists[0],
                        })),
                        genres: { rows: [] },
                      }
                    : {},
              });
            return route.continue();
          });
          await page.goto(base);
          await page.locator(".vy-feature").first().waitFor();
          const name = width + "-" + scale + "-" + theme;
          console.log(
            name,
            await page.evaluate(() => [
              performance.now(),
              performance.getEntriesByName("first-contentful-paint")[0]
                ?.startTime,
            ]),
          );
          await page.waitForTimeout(650);
          const shot = (label) =>
            page.screenshot({ path: out + "/" + name + "-" + label + ".png" });
          await shot("home");
          if (process.argv.includes("--endurance")) {
            const cdp = await page.context().newCDPSession(page);
            const opener = page.getByLabel("Open full screen player");
            const dialog = page.getByRole("dialog", { name: "Now Playing" });
            const audio = await page.evaluateHandle(() => window.__mcAudio);
            for (let cycle = 1; cycle <= 30; cycle++) {
              await opener.click();
              await dialog.waitFor();
              await page.waitForTimeout(650);
              await page.keyboard.press("Escape");
              await dialog.waitFor({ state: "detached" });
              await opener.waitFor();
              assert.ok(await audio.evaluate((a) => a === window.__mcAudio));
              if (cycle % 5 === 0) {
                await cdp.send("HeapProfiler.collectGarbage");
                console.log(
                  cycle,
                  await cdp.send("Runtime.getHeapUsage"),
                  await cdp.send("Memory.getDOMCounters"),
                );
              }
            }
            assert.deepEqual(errors, []);
            console.log("30 opens passed");
            break matrix;
          }
          if (width === 1440 && scale === 1) {
            await page.getByLabel("Open full screen player").click();
            await page.getByRole("dialog", { name: "Now Playing" }).waitFor();
            await page.waitForTimeout(1100);
            await shot("stage");
            await page.keyboard.press("Escape");
            await page
              .getByRole("dialog", { name: "Now Playing" })
              .waitFor({ state: "detached" });
            const volume = page.getByRole("button", {
              name: "Volume",
              exact: true,
            });
            await volume.focus();
            await page.keyboard.press("Tab");
            const slider = page.getByLabel("Volume level");
            await slider.waitFor();
            assert.ok(
              await slider.evaluate((el) => el === document.activeElement),
            );
            await page.keyboard.press("Escape");
            assert.ok(
              await volume.evaluate((el) => el === document.activeElement),
            );
            await page
              .getByRole("button", { name: "Queue", exact: true })
              .click();
            const handle = page.getByRole("separator", {
              name: "Resize Up next",
            });
            await handle.press("ArrowLeft");
            assert.equal(await handle.getAttribute("aria-valuenow"), "340");
            await page.waitForTimeout(500);
            await shot("queue");
          }
          assert.deepEqual(errors, []);
          await page.close();
        }
} finally {
  await browser.close();
  server.stop(true);
}
