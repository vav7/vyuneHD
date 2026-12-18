import { afterAll, beforeEach, expect, mock, test } from 'bun:test';

const yt = await import('../server/yt.ts');

const track = {
  id: 'playlist123', title: 'Blue Hour', artist: 'Violet Current', album: '',
  duration: 180, isUpload: true, playlist: true, videoAudio: false,
  preferOpus: true, explicit: null,
};
const studio = { id: 'studio12345', title: track.title, artists: [track.artist], duration: 180 };
const calls: string[] = [];
let match = false, found = false;

mock.module('../server/saavn.ts', () => ({
  saavnDetails: async (id: string) => { calls.push(id); return { id }; },
  findSaavnMatch: async () => { calls.push('match'); return match ? studio : null; },
  saavnStreamUrl: async () => ({ url: 'https://fixture.invalid/aac', bitrate: 320000 }),
}));
mock.module('../server/yt.ts', () => ({
  ...yt,
  linkedCounterpart: async () => ({videoId: studio.id}),
  searchSongs: async () => {
    calls.push('search');
    return found ? [{...studio, title: 'Blue Hour Live', id: 'concert1234'}, studio] : [];
  },
  resolveStream: async (id: string) => {
    calls.push(id);
    return { url: 'https://fixture.invalid/' + id, isVideoCut: id === track.id };
  },
}));
const { resolveAudio } = await import('../server/audio.ts');
beforeEach(() => { calls.length = 0; match = found = false; });
afterAll(() => mock.restore());

test('playlist OMV prefers its paired ATV even when a catalogue match exists', async () => {
  match = true;
  expect((await resolveAudio({...track, officialVideo: true}))?.videoId).toBe(studio.id);
  expect(calls).not.toContain('search');
});

test('a Saavn ID uses the direct details path', async () => {
  const stream = await resolveAudio({ ...track, source: 'saavn', id: 'saavn123', playlist: false });
  expect(stream?.source).toBe('saavn');
  expect(calls).toEqual(['saavn123']);
});

test('playlist video can play the matched Saavn recording', async () => {
  match = true;
  const stream = await resolveAudio(track);
  expect(stream?.source).toBe('saavn');
  expect(calls).toContain('match');
});

test('playlist prefers a studio track, then keeps its original as fallback', async () => {
  found = true;
  expect((await resolveAudio(track))?.videoId).toBe(studio.id);
  expect(calls).not.toContain('concert1234');
  found = false;
  expect((await resolveAudio(track))?.videoId).toBe(track.id);
});

test('explicit video uses the matching audio cut without catalogue lookup', async () => {
  expect((await resolveAudio({ ...track, videoAudio: true }))?.videoId).toBe(track.id);
  expect(calls).toEqual([track.id]);
});

test('VISIONOS rejects a refused opening and caches a verified minimal-header retry', async () => {
  const original = globalThis.fetch;
  const headers: Headers[] = [];
  const url = 'https://audio.googlevideo.com/track?c=VISIONOS';
  try {
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/visitor_id')) return Response.json({responseContext: {visitorData:'test'}});
      if (String(input).includes('/player')) return Response.json({
        playabilityStatus: {status:'OK'}, videoDetails: {author:'Violet Current - Topic'},
        streamingData: {adaptiveFormats: [{url, itag: 251, mimeType: 'audio/webm', contentLength: '8'}]},
      });
      headers.push(new Headers(init?.headers));
      if (headers.length < 4) return new Response(null, {status:403});
      return new Response('abcdefgh', {status:206, headers:{'Content-Range':'bytes 0-7/8'}});
    }, {preconnect: original.preconnect});
    expect(await yt.resolveFastAudio('opening1234')).toBeNull();
    expect((await yt.resolveFastAudio('opening1234'))?.url).toBe(url);
    expect((await yt.resolveFastAudio('opening1234'))?.url).toBe(url);
    expect(headers.length).toBe(4);
    expect(headers[2].get('X-YouTube-Client-Name')).toBe('82');
    expect(headers[3].has('X-YouTube-Client-Name')).toBe(false);
    expect(headers[3].get('Range')).toBe('bytes=0-65535');
  } finally { globalThis.fetch = original; }
});

test('refresh after a failed Saavn transfer switches to a studio alternative', async () => {
  found = match = true;
  expect((await resolveAudio(track, 'saavn'))?.videoId).toBe(studio.id);
  expect(calls).not.toContain('match');
});
