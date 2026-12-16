import { mock, test, expect, afterAll } from 'bun:test';

const size = 2 ** 21;
const id = 'fixture1234';
let lookups = 0;
let requests = 0;
mock.module('../server/yt.js', () => ({
  getYT: async () => ({
    actions: {
      execute: async (_, {videoId}) => {
        lookups++;
        return { data: { streamingData: { adaptiveFormats: [{
          url: 'https://fixture.invalid/video', mimeType: 'video/mp4',
          height: 1080, contentLength: videoId===id?size:32*1024*1024, itag: 137,
        }] } } };
      },
    },
  }),
}));
mock.module('@distube/ytdl-core', () => ({
  Ytdl: class { async getInfo(url) {
    const format={url:'https://fixture.invalid/video',hasVideo:true,container:'mp4',height:1080,contentLength:32*1024*1024};
    return {formats:[{...format,itag:399},...(url.endsWith('sameformat1')?[{...format,height:720,itag:137}]:[])]};
  } },
  createPoTokenProvider: async () => null,
}));
const { proxyVideoStream } = await import('../server/videoStream.js');
const original = globalThis.fetch;
globalThis.fetch = async (url, { headers }) => {
  expect(url).toBe('https://fixture.invalid/video');
  requests++;
  const [start, end] = headers.Range.slice(6).split('-').map(Number);
  return new Response(new Uint8Array(end - start + 1).fill(42), {
    status: 206,
    headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size },
  });
};
afterAll(() => { globalThis.fetch = original; mock.restore(); });

test('shared format lookup, bounded opening fragment, valid seek and suffix ranges', async () => {
  const [metadata, opening] = await Promise.all([
    proxyVideoStream(id, null, 'HEAD'), proxyVideoStream(id, 'bytes=0-'),
  ]);
  expect(metadata.status).toBe(200);
  expect(metadata.headers.get('content-length')).toBe(String(size));
  expect(lookups).toBe(1);
  expect(opening.status).toBe(206);
  expect((await opening.arrayBuffer()).byteLength).toBe(262144);
  const cached = await proxyVideoStream(id, 'bytes=0-1');
  expect(Array.from(new Uint8Array(await cached.arrayBuffer()))).toEqual([42, 42]);
  expect(requests).toBe(1);
  const seek = await proxyVideoStream(id, 'bytes=262144-262399');
  expect((await seek.arrayBuffer()).byteLength).toBe(256);
  const suffix = await proxyVideoStream(id, 'bytes=-32');
  expect(suffix.headers.get('content-range')).toBe('bytes 2097120-2097151/2097152');
  expect((await suffix.arrayBuffer()).byteLength).toBe(32);
  expect((await proxyVideoStream(id, 'bytes=100-1')).status).toBe(416);
  expect((await proxyVideoStream(id, 'bytes=2097152-')).status).toBe(416);
  expect((await proxyVideoStream(id, 'bytes=0-', 'GET', AbortSignal.abort())).status).toBe(499);
});

test('16 MiB handoff selects the IOS itag or requests a clean restart',async()=>{
 const range='bytes=16777216-16777471';
 const same=await proxyVideoStream('sameformat1',range);
 expect(same.status).toBe(206);
 expect((await same.arrayBuffer()).byteLength).toBe(256);
 const changed=await proxyVideoStream('newformat12',range);
 expect(changed.status).toBe(409);
 expect(changed.headers.get('X-Vyune-Rendition-Changed')).toBe('1');
 const restart=await proxyVideoStream('newformat12','bytes=0-1','GET',null,true);
 expect(restart.status).toBe(206);
});

test('403 and empty IOS responses retry through ytdl from byte zero', async () => {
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
