import { expect, test, afterEach } from 'bun:test';
import { resilientFetch, mediaHeaders } from '../server/network.ts';

const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });

test('socket resets retry two times with a fresh connection and replayable POST', async () => {
  const bodies: string[] = [];
  globalThis.fetch = Object.assign(async (input: Request, init: RequestInit) => {
    bodies.push(await input.text());
    if (bodies.length > 1) {
      const headers = new Headers(init.headers);
      expect(headers.get('Connection')).toBe('close');
      expect(headers.get('X-Youtube-Client-Name')).toBe('82');
    }
    if (bodies.length < 3) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } });
    return new Response('ok');
  }, { preconnect: original.preconnect });
  const response = await resilientFetch(new Request('https://fixture.invalid/player', {
    method: 'POST', headers: { 'X-Youtube-Client-Name': '82' }, body: 'payload',
  }));
  expect(await response.text()).toBe('ok');
  expect(bodies).toEqual(['payload', 'payload', 'payload']);
});

test('cancellation stops backoff and non-socket failures are terminal', async () => {
  let calls = 0;
  globalThis.fetch = Object.assign(async () => {
    calls++;
    throw new Error(calls === 1 ? 'The socket connection was closed unexpectedly.' : 'invalid URL');
  }, { preconnect: original.preconnect });
  await expect(resilientFetch('https://fixture.invalid', { signal: AbortSignal.timeout(25) })).rejects.toThrow();
  expect(calls).toBe(1);
  await expect(resilientFetch('https://fixture.invalid')).rejects.toThrow('invalid URL');
  expect(calls).toBe(2);
});

test('client headers follow the signed media URL and only web clients send an origin', () => {
  for (const [name, id] of Object.entries({IOS:5, ANDROID:3, ANDROID_VR:28, VISIONOS:82, WEB:1, MWEB:2, WEB_REMIX:67})) {
    const headers = mediaHeaders(new URL('https://fixture.googlevideo.com/video?c=' + name + '&cver=1.02'));
    expect(headers['User-Agent']).toBeTruthy();
    expect(headers['X-YouTube-Client-Version']).toBe('1.02');
    expect(headers['X-YouTube-Client-Name']).toBe(String(id));
    for (const key of ['Origin','Referer','X-Origin']) expect(key in headers).toBe(name.includes('WEB'));
  }
});
