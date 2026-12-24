import { afterAll, beforeEach, expect, mock, test } from 'bun:test';

const yt = await import('../server/yt.ts');

const track = {
  id: 'playlist123', title: 'Blue Hour', artist: 'Violet Current', album: '',
  duration: 180, isUpload: true, playlist: true, videoAudio: false,
  preferOpus: true, explicit: null,
};
const studio = { id: 'studio12345', title: track.title, artists: [track.artist], duration: 180 };
const calls: string[] = [];
let candidate = studio;
let detailsId: string | undefined;
let stalled = false;
let match = false, found = false;

mock.module('../server/saavn.ts', () => ({
  saavnDetails: async (id: string) => { calls.push(id); return { ...candidate, id: detailsId ?? id }; },
  findSaavnMatch: async () => { calls.push('match'); return match ? candidate : null; },
  saavnStreamUrl: async () => ({ url: 'https://fixture.invalid/aac', bitrate: 320000 }),
}));
mock.module('../server/yt.ts', () => ({
  ...yt,
  linkedCounterpart: async () => ({videoId: studio.id, track: candidate}),
  searchSongs: async () => {
    calls.push('search');
    if (stalled) await new Promise(() => {});
    return found ? [{...studio, title: 'Blue Hour Live', id: 'concert1234'}, candidate] : [];
  },
  resolveStream: async (id: string) => {
    calls.push(id);
    return { url: 'https://fixture.invalid/' + id, isVideoCut: id === track.id };
  },
}));
const { resolveAudio, studioSongs } = await import('../server/audio.ts');
beforeEach(() => { calls.length = 0; candidate = studio; detailsId = undefined; stalled = match = found = false; });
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

test('a fast catalogue result cannot displace the matching playlist ATV', async () => {
  match = found = true;
  expect((await resolveAudio(track))?.videoId).toBe(studio.id);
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

test('a refused YouTube transfer can recover through a matched recording', async () => {
  found = match = true;
  expect((await resolveAudio({...track, officialVideo: true}, 'VISIONOS'))?.source).toBe('saavn');
});

test('refresh after a failed Saavn transfer switches to a studio alternative', async () => {
  found = match = true;
  expect((await resolveAudio(track, 'saavn'))?.videoId).toBe(studio.id);
  expect(calls).not.toContain('match');
});

test('Apple Music playlist track resolves exact studio audio and enforces feat. credits', async () => {
  const appleTrack = {
    ...track,
    id: 'apple:987654',
    source: 'apple',
    title: 'Blue Hour (feat. JENNIE)',
    artist: 'Violet Current',
    playlist: false,
    isUpload: false,
  };
  const solo = { id: 'solo1234567', title: 'Blue Hour', artists: ['Violet Current'], duration: 180 };
  const feat = { id: 'feat1234567', title: 'Blue Hour (feat. JENNIE)', artists: ['Violet Current', 'JENNIE'], duration: 180 };
  expect(studioSongs([solo, feat], appleTrack.title, appleTrack.artist, '', 180).map(s => s.id)).toEqual(['feat1234567']);
  match = true;
  candidate = feat;
  const resolved = await resolveAudio(appleTrack);
  expect(resolved?.source).toBe('saavn');
});

const catalog = { ...track, id: 'apple:987654', source: 'apple', playlist: false, isUpload: false };

test('contradictory details or search hits never reach transport, including refresh', async () => {
  found = match = true;
  for (const change of [{ artists: ['Wrong singer'] }, { album: 'Blue Hour (Live)' }, { duration: 260 }]) {
    candidate = { ...studio, ...change };
    for (const failed of [undefined, 'saavn', 'VISIONOS']) {
      expect(await resolveAudio(catalog, failed)).toBeNull();
      expect(await resolveAudio({ ...catalog, source: 'saavn', id: 'saavn123' }, failed)).toBeNull();
    }
  }
  expect(calls).not.toContain(studio.id);
});

test('direct details must return the requested provider ID', async () => {
  detailsId = 'other123';
  expect(await resolveAudio({ ...catalog, source: 'saavn', id: 'saavn123' })).toBeNull();
});

test('contradictory linked track is rejected and exact video stays pinned through failure', async () => {
  candidate = { ...studio, artists: ['Other singer'] };
  expect((await resolveAudio({ ...track, officialVideo: true }))?.videoId).not.toBe(studio.id);
  expect(calls).not.toContain(studio.id);
  calls.length = 0;
  expect((await resolveAudio({ ...track, videoAudio: true }, 'IOS'))?.mediaId).toBe(track.id);
  expect(calls).toEqual([track.id]);
});

test('pipe-tail intent survives lookup and failed-client fallback', async () => {
  found = match = true;
  for (const failed of [undefined, 'saavn', 'IOS']) {
    expect(await resolveAudio({ ...catalog, title: 'Blue Hour | Live' }, failed)).toBeNull();
  }
});

test('a stalled search cannot hold a verified fallback past its preference window', async () => {
  stalled = match = true;
  const start = Date.now();
  const stream = await resolveAudio(catalog);
  expect(stream?.mediaId).toBe(studio.id);
  expect(Date.now() - start).toBeLessThan(2200);
});
