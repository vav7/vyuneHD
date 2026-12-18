import { cinemaScale } from '../web/src/lib/cinemaScale.ts';
import { Readable } from 'node:stream';
import { mock, test, expect, afterAll } from 'bun:test';

const size = 2 ** 21;
const id = 'fixture1234';
let lookups = 0;
let ios = 0;
const downloads = [];
let requests = 0;
mock.module('../server/yt.ts', () => ({
  visionPlayer: async () => null,
  getYT: async () => ({
    actions: {
      execute: async (_, {videoId}) => {
        ios++;
        return { data: { streamingData: { adaptiveFormats: [{
          url: videoId === id ? 'https://fixture.invalid/small' : 'https://fixture.invalid/video', mimeType: 'video/mp4',
          height: 1080, contentLength: videoId===id?size:32*1024*1024, itag: 137,
        }] } } };
      },
    },
  }),
}));
mock.module('@distube/ytdl-core', () => ({
  Ytdl: class { async getInfo(url) {
    lookups++;
    const format = {
      url: url.endsWith(id) ? 'https://fixture.invalid/small' : 'https://fixture.invalid/video',
      hasVideo: true, container: 'mp4', height: 1080,
      contentLength: url.endsWith(id) ? size : 32 * 1024 * 1024,
    };
    return {formats:[{...format,itag:399},...(url.endsWith('sameformat1')?[{...format,height:720,itag:137}]:[])]};
  }
  download(info, { format, range, signal }) {
    expect(info.formats).toContain(format);
    expect(signal.aborted).toBe(false);
    downloads.push([format.itag, range.start, range.end]);
    return Readable.from([new Uint8Array(range.end - range.start + 1).fill(42)]);
  } },
  createPoTokenProvider: async () => null,
}));
const { proxyVideoStream } = await import('../server/videoStream.ts');
const original = globalThis.fetch;
globalThis.fetch = async (url, { headers }) => {
  expect(url).toMatch(/^https:\/\/fixture\.invalid\/(video|small)$/);
  requests++;
  const [start, end] = headers.Range.slice(6).split('-').map(Number);
  return new Response(new Uint8Array(end - start + 1).fill(42), {
    status: 206,
    headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + (url.endsWith('/small') ? size : 32*1024*1024) },
  });
};
afterAll(() => { globalThis.fetch = original; mock.restore(); });

test('shared format lookup, bounded opening fragment, valid seek and suffix ranges', async () => {
  const [metadata, opening] = await Promise.all([
    proxyVideoStream(id, null, 'HEAD'), proxyVideoStream(id, 'bytes=0-262143'),
  ]);
  expect(metadata.status).toBe(200);
  expect(metadata.headers.get('content-length')).toBe(String(size));
  expect(ios).toBe(1);
  expect(lookups).toBe(0);
  expect(opening.status).toBe(206);
  expect((await opening.arrayBuffer()).byteLength).toBe(262144);
  const cached = await proxyVideoStream(id, 'bytes=0-1');
  expect(Array.from(new Uint8Array(await cached.arrayBuffer()))).toEqual([42, 42]);
  expect(requests).toBe(1);
  const entire = await proxyVideoStream(id, 'bytes=0-');
  expect(entire.headers.get('content-length')).toBe('262144');
  expect((await entire.arrayBuffer()).byteLength).toBe(262144);
  expect(requests).toBe(1);
  const full = await proxyVideoStream(id);
  expect(full.status).toBe(200);
  expect((await full.arrayBuffer()).byteLength).toBe(size);
  expect(requests).toBe(2);
  const seek = await proxyVideoStream(id, 'bytes=262144-262399');
  expect((await seek.arrayBuffer()).byteLength).toBe(256);
  const suffix = await proxyVideoStream(id, 'bytes=-32');
  expect(suffix.headers.get('content-range')).toBe('bytes 2097120-2097151/2097152');
  expect((await suffix.arrayBuffer()).byteLength).toBe(32);
  expect((await proxyVideoStream(id, 'bytes=100-1')).status).toBe(416);
  expect((await proxyVideoStream(id, 'bytes=2097152-')).status).toBe(416);
  expect((await proxyVideoStream(id, 'bytes=0-', 'GET', AbortSignal.abort())).status).toBe(499);
});

test('large seeks stay on the original rendition and cap upstream ranges at 2 MiB', async () => {
  for (const videoId of ['sameformat1', 'newformat12']) {
    const before = ios;
    await proxyVideoStream(videoId, null, 'HEAD');
    const result = await proxyVideoStream(videoId, 'bytes=16777216-');
    expect(result.status).toBe(206);
    expect(result.headers.get('content-range')).toBe('bytes 16777216-18874367/33554432');
    expect(result.headers.get('content-length')).toBe('2097152');
    expect(result.headers.get('accept-ranges')).toBe('bytes');
    expect((await result.arrayBuffer()).byteLength).toBe(2097152);
    expect(ios).toBe(before + 1);
  }
});

test('unaligned reads split at the IOS boundary without changing the browser range', async () => {
  const originalFetch = globalThis.fetch;
  const ranges = [];
  try {
    globalThis.fetch = (url, init) => {
      ranges.push(init.headers.Range);
      return originalFetch(url, init);
    };
    const response = await proxyVideoStream('crossformat', 'bytes=16777206-16777225');
    expect(response.headers.get('content-range')).toBe('bytes 16777206-16777225/33554432');
    expect((await response.arrayBuffer()).byteLength).toBe(20);
    expect(ranges).toEqual(['bytes=16777206-16777215', 'bytes=16777216-16777225']);
  } finally { globalThis.fetch = originalFetch; }
});

test('403 and empty responses retry without changing the requested bytes', async () => {
  const upstream = globalThis.fetch;
  try {
    for (const status of [403,206]) {
      let attempts=0;
      globalThis.fetch = (...args) => attempts++ ? upstream(...args) :
        Promise.resolve(new Response(new Uint8Array(), {status}));
      const result = await proxyVideoStream('badfast0'+status, 'bytes=0-9');
      expect(result.status).toBe(206);
      expect((await result.arrayBuffer()).byteLength).toBe(10);
      expect(attempts).toBe(2);
    }
  } finally { globalThis.fetch = upstream; }
});

test('truncated body resumes at the first missing byte', async () => {
  const upstream = globalThis.fetch;
  const ranges = [];
  try {
    globalThis.fetch = async (url, opts) => {
      ranges.push(opts.headers.Range);
      if (ranges.length > 1) return upstream(url, opts);
      return new Response(new Uint8Array([1, 2]), {
        status: 206, headers: { 'Content-Range': 'bytes 500-503/33554432' },
      });
    };
    const result = await proxyVideoStream('newformat12', 'bytes=500-503');
    expect([...new Uint8Array(await result.arrayBuffer())]).toEqual([1, 2, 42, 42]);
    expect(ranges).toEqual(['bytes=500-503', 'bytes=502-503']);
  } finally { globalThis.fetch = upstream; }
});

test('cinema crop ignores fades, asymmetric edges and ordinary widescreen frames', () => {
  function sample(top, bottom, brightness = 120) {
    const data = new Uint8ClampedArray(160 * 90 * 4);
    data.fill(brightness, top * 640, (90 - bottom) * 640);
    return cinemaScale(data);
  }
  expect(sample(11, 11)).toBeCloseTo(90 / 68);
  expect(sample(18, 18)).toBe(1.38);
  for (const bars of [[0, 0], [12, 0], [13, 7], [23, 23], [12, 12, 15]])
    expect(sample(...bars)).toBe(1);
});

test('rejects a 206 carrying the wrong offset before emitting any bytes', async () => {
  const upstream = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = (...args) => calls++ ? upstream(...args) :
      Promise.resolve(new Response(new Uint8Array([1, 2]), {
        status: 206, headers: { 'Content-Range': 'bytes 0-1/33554432' },
      }));
    const result = await proxyVideoStream('newformat12', 'bytes=123-124');
    expect([...new Uint8Array(await result.arrayBuffer())]).toEqual([42, 42]);
    expect(calls).toBe(2);
  } finally { globalThis.fetch = upstream; }
});

test('matching ytdl rendition takes over after a CDN refusal and stays warm beyond 16 MiB', async () => {
  const upstream = globalThis.fetch;
  try {
    let directCalls = 0;
    globalThis.fetch = async () => { directCalls++; return new Response(null, {status:403}); };
    const before = lookups;
    const first = await proxyVideoStream('sameformat1', 'bytes=200-299');
    expect((await first.arrayBuffer()).byteLength).toBe(100);
    expect(downloads.at(-1)).toEqual([137, 200, 299]);
    const retry = await proxyVideoStream('sameformat1', 'bytes=300-399');
    expect((await retry.arrayBuffer()).byteLength).toBe(100);
    expect(directCalls).toBe(1);
    const seek = await proxyVideoStream('sameformat1', 'bytes=20971520-20971619');
    expect((await seek.arrayBuffer()).byteLength).toBe(100);
    expect(downloads.at(-1)).toEqual([137, 20971520, 20971619]);
    expect(lookups).toBe(before + 1);
  } finally { globalThis.fetch = upstream; }
});

test('a backward seek reuses a slice of a complete, matching cached range', async () => {
  const range = await proxyVideoStream('cachedseek1', 'bytes=16777216-');
  expect((await range.arrayBuffer()).byteLength).toBe(size);
  const before = requests;
  const hit = await proxyVideoStream('cachedseek1', 'bytes=16777400-16777405');
  expect(hit.headers.get('content-range')).toBe('bytes 16777400-16777405/33554432');
  expect([...new Uint8Array(await hit.arrayBuffer())]).toEqual(Array(6).fill(42));
  expect(requests).toBe(before);
});
