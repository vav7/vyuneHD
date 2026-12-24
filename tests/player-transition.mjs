/* bun tests/player-transition.mjs measures the production build with fixed artwork and audio. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';

const port = 5100 + (process.pid % 500);
const base = `http://localhost:${port}`;
const output = process.env.VYUNE_BENCH_ARTIFACTS;
const captureTrace = process.env.VYUNE_BENCH_TRACE === '1';
const verify = process.argv.includes('--verify');
const verifyNavigation = process.argv.includes('--navigation');
const coldOnly = process.argv.includes('--cold');
const rasterCover = process.argv.includes('--raster-cover');
const measurePresented = process.argv.includes('--presented');
const frameMs = 1000 / 60;
const coverPath = rasterCover ? '/fixture-cover.jpg' : '/fixture-cover.svg';
const track = { id: 'transition-1', source: 'saavn', title: 'Blue Hour', artists: ['Violet Current'], album: 'Light After Dark', duration: 45, thumb: base + coverPath };
const cover = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">
  <defs><linearGradient id="sky" x2=".9" y2="1"><stop stop-color="#102844"/><stop offset="1" stop-color="#431f6a"/></linearGradient>
  <radialGradient id="sun" cx="45%" cy="34%" r="64%"><stop stop-color="#fff0bd"/><stop offset=".45" stop-color="#ff9d81"/><stop offset="1" stop-color="#cb3f6c"/></radialGradient></defs>
  <path fill="url(#sky)" d="M0 0h1000v1000H0z"/><circle cx="570" cy="426" r="283" fill="url(#sun)"/>
  <path fill="#202640" d="M0 724l216-230 120 126 158-176 304 332 202-112v336H0z"/>
  <path fill="#181b2e" d="m0 841 180-173 167 118 148-106 196 143 147-67 162 96v148H0z"/>
  <text x="58" y="112" fill="#ffeacb" font-family="sans-serif" font-size="50" letter-spacing="12">BLUE HOUR</text>
  <text x="60" y="933" fill="#c6b3d8" font-family="sans-serif" font-size="22" letter-spacing="8">VIOLET CURRENT</text>
</svg>`;
const bitmap = rasterCover ? await readFile(new URL('../web/public/preview-bg-d-3.jpg', import.meta.url)) : undefined;

// Silent PCM keeps the real media clock running.
const rate = 8000;
const wav = Buffer.alloc(44 + rate * 45 * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);


function frameBudget(gaps, lostForeground) {
  const missed = gaps.reduce((sum, ms) => sum + Math.max(0, Math.round(ms / frameMs) - 1), 0);
  const onTime = gaps.length ? gaps.length / (gaps.length + missed) : 0;
  const worst = gaps.length ? Math.max(...gaps) : null;
  return { frameGaps: gaps.length, worstMs: worst, estimatedMissedVsyncs: missed, onTime,
    passedFrameBudget: worst !== null && worst <= 33 && onTime >= 0.99 && !lostForeground };
}

function presentedFrames(trace, lostForeground) {
  const { traceEvents } = JSON.parse(trace);
  const start = traceEvents.find((event) => event.name === 'vyune-open-start')?.ts;
  const end = traceEvents.find((event) => event.name === 'vyune-open-sample-end')?.ts;
  if (start === undefined || end === undefined) return null;
  const timestamps = [...new Set(traceEvents.filter((event) => event.name === 'Display::FrameDisplayed').map((event) => event.ts))].sort((a, b) => a - b);
  const gaps = [];
  // Count gaps overlapping the sample, including the interval spanning the click if the display was active.
  for (let index = 1; index < timestamps.length; index++) {
    const previous = timestamps[index - 1];
    const current = timestamps[index];
    if (previous >= end) break;
    if (current < start || start - previous > frameMs * 1000) continue;
    gaps.push((current - previous) / 1000);
  }
  return gaps.length ? frameBudget(gaps, lostForeground) : null;
}

const server = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
let browser;
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await fetch(base).then((res) => res.ok).catch(() => false)) break;
    if (attempt === 79 || server.exitCode !== null) throw new Error('Production build did not start');
    await wait(125);
  }
  if (output) await mkdir(output, { recursive: true });
  const desktop = ['desktop', { width: 1360, height: 820 }, 1];
  const phone = ['mobile-viewport', { width: 390, height: 844 }, 2];
  const viewports = coldOnly ? Array.from({ length: 5 }, (_, i) => [`desktop-cold-${i + 1}`, desktop[1], desktop[2]]) : process.argv.includes('--phone') ? [phone] : [desktop, phone];
  for (const [name, viewport, deviceScaleFactor] of viewports) {
    const mobile = name === phone[0];
    if (!browser) {
      browser = await chromium.launch({ channel: 'chrome', headless: process.env.VYUNE_BENCH_HEADLESS === '1' });
      const browserCdp = await browser.newBrowserCDPSession();
      const { gpu } = await browserCdp.send('SystemInfo.getInfo');
      console.log(JSON.stringify({ renderer: gpu.auxAttributes?.glRenderer, gpuCompositing: gpu.featureStatus?.gpu_compositing }));
    }
    const page = await browser.newPage({ viewport, deviceScaleFactor, serviceWorkers: 'block', colorScheme: 'dark', hasTouch: mobile });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (error) => { console.error(page.url(), error.message); errors.push(error.stack || error.message); });
    await page.addInitScript(({ track }) => { localStorage.setItem("vy-view","art"); localStorage.setItem('mc-player', JSON.stringify({ queue: [track], index: 0, autoDj: false })); }, { track });
    let streamRequests = 0;
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname === coverPath || url.pathname === '/api/img') {
        return route.fulfill({ contentType: bitmap ? 'image/jpeg' : 'image/svg+xml', body: bitmap ?? cover });
      }
      if (url.pathname === '/fixture.wav') {
        streamRequests++;
        const start = Number(route.request().headers().range?.match(/bytes=(\d+)/)?.[1] ?? 0);
        return route.fulfill({contentType:'audio/wav', status:206, headers:{
          'accept-ranges':'bytes', 'content-range':'bytes ' + start + '-' + (wav.length - 1) + '/' + wav.length
        }, body:wav.subarray(start)});
      }
      if (url.pathname === '/api/stream' || url.pathname.startsWith('/api/audio/warm/')) return route.fulfill({ json: { url: `${base}/fixture.wav`, source: 'saavn' } });
      if (url.pathname === '/api/home') return route.fulfill({ json: { charts: { tracks: [track] }, global: { tracks: [track] }, genres: { rows: [] } } });
      if (verifyNavigation && url.pathname === '/api/search/page') {
        const rows = Array.from({ length: 32 }, (_, i) => ({
          kind: 'browse',
          item: { kind: 'album', id: `album-${i + 1}`, title: `Blue Hour Edition ${i + 1}`, subtitle: 'Violet Current', thumb: track.thumb },
        }));
        return route.fulfill({ json: { rows, continuation: null } });
      }
      if (verifyNavigation && url.pathname === '/api/album') {
        return route.fulfill({ json: { title: 'Blue Hour Edition 16', year: '2026', thumb: track.thumb, artists: [{ name: 'Violet Current' }], tracks: [track] } });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
      return route.continue();
    });
    await page.goto(base, { waitUntil: 'load' });
    await page.bringToFront();
    const opener = page.getByRole('button', { name: 'Open full screen player' });
    const dialog = page.getByRole('dialog', { name: 'Now Playing' });
    await page.locator('.mc-col-chrome').getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForFunction(() => window.__mcAudio.currentTime > 0.15);
    await page.waitForTimeout(650);
    if (output) await page.screenshot({ path: join(output, `${name}-compact.png`) });
    const originalRequests = streamRequests;
    const originalElement = await page.evaluateHandle(() => window.__mcAudio);
    const initialAudio = await page.evaluate(() => ({ src: window.__mcAudio.src, time: window.__mcAudio.currentTime }));
    const trace = (measurePresented || (output && captureTrace)) ? await page.context().newCDPSession(page) : undefined;

    const samples = [];
    let presented = null;
    for (let i = 0; i < (coldOnly ? 1 : 6); i++) {
      if (trace && i === 0) {
        await trace.send('Tracing.start', {
          categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink.user_timing,benchmark,cc,gpu,viz,toplevel',
          transferMode: 'ReturnAsStream',
        });
      }
      await page.evaluate((checkArtwork) => {
        window.transitionSample = new Promise((resolve) => {
          document.addEventListener('click', () => {
            const start = performance.now();
            performance.mark('vyune-open-start');
            const gaps = [];
            const spikes = [];
            let last;
            let mount;
            const mini = document.querySelector('.mini-credit .vy-cover');
            const origin = mini.getBoundingClientRect();
            let traveled = false;
            let duplicated = false;
            let lostForeground = !document.hasFocus() || document.visibilityState !== 'visible';
            const checkForeground = () => {
              if (!document.hasFocus() || document.visibilityState !== 'visible') lostForeground = true;
            };
            window.addEventListener('blur', checkForeground);
            document.addEventListener('visibilitychange', checkForeground);
            const frame = (now) => {
              if (last !== undefined) {
                const gap = now - last;
                gaps.push(gap);
                if (gap > 25) spikes.push({ atMs: Math.round(now - start), gapMs: Math.round(gap) });
              }
              last = now;
              if (mount === undefined && document.querySelector('[data-full-screen]')) mount = performance.now() - start;
              const poster = document.querySelector('.stage-layer .vy-poster');
              if (poster && checkArtwork) {
                const box = poster.getBoundingClientRect();
                traveled ||= box.width > origin.width + 2 && box.width < poster.offsetWidth - 2 && !!poster.querySelector("img")?.naturalWidth;
                const visible = node => {
                  for (; node; node = node.parentElement) {
                    const style = getComputedStyle(node);
                    if (style.visibility === 'hidden' || Number(style.opacity) < .05) return false;
                  }
                  return true;
                };
                duplicated ||= visible(mini) && visible(poster);
              }
              if (now - start < 620) requestAnimationFrame(frame);
              else {
                checkForeground();
                window.removeEventListener('blur', checkForeground);
                document.removeEventListener('visibilitychange', checkForeground);
                performance.mark('vyune-open-sample-end');
                resolve({ mount, gaps, spikes, traveled, duplicated, lostForeground });
              }
            };
            requestAnimationFrame(frame);
          }, { capture: true, once: true });
        });
      }, verify);
      await opener.click();
      await dialog.waitFor();
      samples.push(await page.evaluate(() => window.transitionSample));
      if (trace && i === 0) {
        if (measurePresented) {
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        }
        const completed = new Promise((resolve) => trace.once('Tracing.tracingComplete', resolve));
        await trace.send('Tracing.end');
        const { stream } = await completed;
        if (stream) {
          const parts = [];
          for (;;) {
            const { data, eof } = await trace.send('IO.read', { handle: stream });
            parts.push(data);
            if (eof) break;
          }
          await trace.send('IO.close', { handle: stream });
          const recording = parts.join('');
          if (measurePresented) presented = presentedFrames(recording, samples[0].lostForeground);
          if (output && captureTrace) await writeFile(join(output, `${name}-trace.json`), recording);
        }
      }
      if (i === 0 && output) await page.screenshot({ path: join(output, `${name}.png`) });
      await page.keyboard.press('Escape');
      await page.locator('[data-full-screen]').waitFor({ state: 'detached' });
      await opener.waitFor();
      if (verify) assert.equal(await opener.evaluate((element) => document.activeElement === element), true, 'focus returns to the artwork opener');
      await page.waitForTimeout(90);
    }
    const gaps = samples.flatMap((sample) => sample.gaps).sort((a, b) => a - b);
    const percentile = (p) => gaps[Math.ceil(p * gaps.length) - 1];
    const budget = frameBudget(gaps, samples.some((sample) => sample.lostForeground));
    console.log(JSON.stringify({
      name, artwork: bitmap ? 'jpeg' : 'svg', samples: samples.length, mountMs: samples.map((sample) => Math.round(sample.mount)), frameGaps: gaps.length,
      p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(.99), worstMs: budget.worstMs, estimatedMissedVsyncs: budget.estimatedMissedVsyncs,
      ...(coldOnly && { passedFrameBudget: budget.passedFrameBudget }),
      ...(measurePresented && { firstOpenPresented: presented }),
      spikes: samples.flatMap((sample, index) => sample.spikes.map((spike) => ({ open: index + 1, ...spike }))),
      foregroundLosses: samples.flatMap((sample, index) => sample.lostForeground ? [index + 1] : []),
    }));

    if (verify) {
      assert.ok(samples.every((sample) => sample.traveled), 'a loaded cover makes the handoff on every open');
      assert.ok(samples.every((sample) => !sample.duplicated), 'identical cover URLs use one image during the handoff');
      await opener.click();
      const options = dialog.getByRole('button', { name: 'Lyrics options' });
      await options.click();
      const menu = page.getByRole('group', { name: 'Player options' });
      await menu.waitFor();
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
      assert.equal(await options.evaluate((element) => document.activeElement === element), true, 'Escape returns focus to the options button');
      const handle = dialog.getByRole('button', { name: 'Minimize player' });
      await handle.click();
      console.log(name, "minimize");
      await dialog.waitFor({ state: 'detached' });
      // Interrupt opening, reverse it, and check that one stage survives.
      await opener.click();
      await page.keyboard.press('Escape');
      await opener.evaluate(el => el.click());
      await page.locator(".stage-layer:not([inert])").waitFor();
      await page.waitForTimeout(550);
      assert.equal(await dialog.count(), 1);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      console.log(name, 'interruption passed');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await opener.click();
      await dialog.locator('.vy-poster').waitFor();
      assert.ok(await dialog.locator('.vy-poster').evaluate(el => Math.abs(el.getBoundingClientRect().width - el.offsetWidth) < 1), 'reduced motion skips travel');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    }
    if (verifyNavigation) {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      if (mobile) {
        const content = await page.locator('#scrollable-page').boundingBox();
        assert.ok(content && Math.abs(content.x) < 1 && Math.abs(content.width - viewport.width) < 1, 'the phone content fills the viewport');
        assert.equal(await page.getByRole('button', { name: /^(Show|Hide) sidebar$/ }).count(), 0, 'the desktop sidebar toggle is hidden on phones');
        assert.equal(await page.locator('.vy-tabs a').count(), 4);
        assert.ok((await page.locator('.vy-tabs').boundingBox()).y > viewport.height - 110);
      }
      const navigation = page.getByRole('navigation', { name: 'Main navigation' });
      const searchTab = navigation.getByRole('link', { name: 'Search', exact: true });
      await searchTab.click();
      await page.waitForURL('**/search');
      assert.equal(await searchTab.getAttribute('aria-current'), 'page');
      if (output) await page.screenshot({ path: join(output, `${name}-search.png`) });
      const input = page.getByRole('combobox');
      await input.fill('Blue Hour');
      await input.press('Enter');
      await page.getByRole('button',{name:'Albums',exact:true}).filter({has:page.locator('span[aria-hidden]')}).click();
      const album = page.getByRole('button', { name: /Blue Hour Edition 16/ });
      await page.waitForTimeout(320);
      await album.scrollIntoViewIfNeeded();
      await album.evaluate((link) => link.focus({ preventScroll: true }));
      const results = page.locator('#scrollable-page');
      const position = await results.evaluate((el) => el.scrollTop);
      assert.ok(position > 0, 'search results scrolled before opening album');
      await album.press('Enter');
      await page.waitForURL('**/album/album-16');
      await page.getByRole('heading', { name: 'Blue Hour Edition 16' }).waitFor();
      if (output) await page.screenshot({ path: join(output, `${name}-album.png`) });
      if (mobile) await page.goBack();
      else await page.getByRole('button', { name: 'Back', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/search' && url.searchParams.get('q') === 'Blue Hour');
      try {
        await page.waitForFunction((top) => Math.abs(document.querySelector('#scrollable-page').scrollTop - top) < 8, position);
      } catch {
        const current = await results.evaluate((el) => el.scrollTop);
        throw new Error(`Back restored search scroll to ${current}px, expected ${position}px`);
      }
      assert.equal(await album.evaluate((link) => document.activeElement === link), true, 'Back restores the focused result');
      console.log(`${name}: navigation, scroll and focus restoration passed`);
    }
    if (verify && mobile) {
      await page.setViewportSize({width:320,height:568});
      await opener.click();
      await dialog.locator('.stage-controls').waitFor();
      await page.waitForTimeout(550);
      for (const selector of ['.vy-poster','.stage-controls','.stage-tools','.vy-transport','.vy-right']) {
        const rect = await dialog.locator(selector).boundingBox();
        assert.ok(rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 321 && rect.y + rect.height <= 569, selector + ' fits a small phone');
      }
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'detached'});
    }
    assert.equal(streamRequests,originalRequests,'UI changes do not reload the audio');
    assert.ok(await originalElement.evaluate(el => el === window.__mcAudio),'audio element survives');
    const finalAudio = await page.evaluate(() => ({ src: window.__mcAudio.src, time: window.__mcAudio.currentTime, paused: window.__mcAudio.paused }));
    assert.equal(finalAudio.paused, false, 'audio keeps playing');
    assert.equal(finalAudio.src, initialAudio.src, 'the same audio stream survives the transition');
    assert.ok(finalAudio.time > initialAudio.time, 'the playhead advances');
    assert.deepEqual(errors, []);
    await page.close();
    if (coldOnly) {
      await browser.close();
      browser = undefined;
    }
  }
} finally {
  await browser?.close();
  server.kill();
}
