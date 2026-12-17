/* e2e.mjs — concise Playwright smoke suite against the running server. */
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = 3400 + (process.pid % 500);
const BASE = `http://localhost:${PORT}`;

const server = spawn(process.execPath, ['server/index.ts'], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: 'inherit',
});
process.on('exit', () => { try { server.kill('SIGKILL'); } catch {} });

for (let attempt = 0; attempt < 60; attempt++) {
  if (server.exitCode != null) throw new Error('Server exited during startup');
  if (await fetch(BASE).then(r => r.ok).catch(() => false)) break;
  await wait(250);
}
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const useChrome = !executablePath && process.platform === 'win32' && !existsSync(chromium.executablePath())
  && existsSync(process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({
  executablePath,
  channel: useChrome ? 'chrome' : undefined,
  args: ['--no-sandbox', '--disable-gpu'],
});
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('nav[aria-label="Main navigation"]');
  assert.ok((await page.title()).includes('VYUNE'));

  const home = await page.evaluate(() => fetch('/api/home').then((r) => r.json()));
  assert.ok(Array.isArray(home.charts?.tracks) && home.charts.tracks.length > 0, 'home charts populated');

  await page.goto(`${BASE}/search`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('form[role="search"] input[type="search"]');

  await page.route('**/api/suggest?*', route => route.fulfill({ json: {
    items: ['Sample query'],
    rows: [{kind:'browse', item:{kind:'artist', id:'UCexample', title:'Sample Artist'}}],
  }}));
  await page.route('**/api/artist?*', route => route.fulfill({ json: {
    name:'Sample Artist', description:'An artist biography with multiple lines. '.repeat(60),
    sections:[], topSongs:[], discography:[],
  }}));
  await page.getByRole('searchbox').fill('Sample');
  await page.getByRole('option', {name:/Sample Artist/}).click();
  await page.waitForURL('**/artist/UCexample');
  const bio = page.locator('.bio-toggle');
  await bio.scrollIntoViewIfNeeded();
  const height = () => bio.evaluate(el => el.clientHeight);
  const collapsed = await height();
  await bio.click();
  await page.waitForTimeout(400);
  assert.ok(await height() > collapsed, 'biography expands');
  await bio.click();
  await page.waitForTimeout(400);
  assert.equal(await height(), collapsed, 'biography collapses');

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join('; ')}`);
  console.log('e2e.mjs: all smoke checks passed');
} finally {
  await browser.close().catch(() => {});
  try { server.kill('SIGKILL'); } catch {}
}
