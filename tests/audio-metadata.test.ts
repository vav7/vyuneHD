import { expect, test } from 'bun:test';
import { normalizeTrack, parseDuration, parseExplicit } from '../server/normalize.ts';
import { mapTrack, resolveFastAudio, resolveStream } from '../server/yt.ts';
import { api } from '../web/src/lib/api.ts';
import { mergeCatalog } from '../server/catalog.ts';
import type { Track } from '../web/src/lib/types.ts';

test('duration units, release names, linked credits and missing edit evidence survive normalization', () => {
  const track = normalizeTrack({
    artists: ['Alice', 'Friends & Family', 'Album'],
    artistIds: ['UCa', 'UCb', 'MPREb_album'], album: 'Alice', durationSec: '6:02',
  });
  expect(track.artistCredits).toEqual([{name:'Alice', id:'UCa'}, {name:'Friends & Family', id:'UCb'}]);
  expect(track.duration).toBe(362);
  expect(track.durationSec).toBe(362);
  expect(track.explicit).toBeUndefined();
  expect(normalizeTrack({ artists: [], durationMs: 362400, explicit: false })).toMatchObject({
    durationSec: 362.4, explicit: false,
  });
  expect(parseDuration('1:06:02')).toBe(3962);
  expect(parseDuration('6:72')).toBe(0);
  expect(parseDuration('6s')).toBe(0);
  expect(parseDuration('362.4')).toBe(362.4);
  expect(parseExplicit('notExplicit')).toBe(false);
  expect(parseExplicit('explicit')).toBe(true);
  expect(parseExplicit('unknown')).toBeUndefined();
  expect(mapTrack({id:'123', title:'Rain', artists:[{name:'Alice'}]})?.explicit).toBeUndefined();
});

test('catalog enrichment cannot erase a known clean flag or replace it with explicit', () => {
  const clean = { id: 'clean', title: 'Rain', artists: ['Alice'], duration: 180, explicit: false };
  const unknown = { ...clean, id:'unknown', explicit:undefined };
  const explicit = { ...clean, id:'explicit', explicit:true };
  expect(mergeCatalog([clean, unknown, explicit]).map(row => row.explicit)).toEqual([false, true]);
});

test('warm, stream and retry agree on exact video, raw title, clock, language and edit', async () => {
  const requests: URL[] = [];
  const original = globalThis.fetch;
  try {
    globalThis.fetch = Object.assign(async (url: RequestInfo | URL) => {
      requests.push(new URL(String(url), 'https://fixture.invalid'));
      return Response.json({});
    }, {preconnect: original.preconnect});
    const selected: Track = {
      source:'yt', id:'selected123', title:'Rain | Live-in-Concert', album:'Alice (Live)',
      artists:['Alice'], language:'English', duration:0, durationSec:362, explicit:false,
      playlistItem:true, isVideo:true, recordingId:'recording-1',
    };
    await api.stream(selected, false, undefined, true);
    await api.stream(selected);
    await api.stream(selected, true);
    for (const { searchParams } of requests) {
      expect(Object.fromEntries(searchParams)).toMatchObject({
        id:selected.id, title:selected.title, album:selected.album, language:'English', duration:'362',
        explicit:'0', videoAudio:'1', recordingId:'recording-1',
      });
    }
    expect(requests[0].pathname).toBe('/api/audio/warm/selected123');
    expect(requests[2].searchParams.get('refresh')).toBe('1');
    await api.stream({...selected, isVideo:false, explicit:undefined, thumb:'https://i.ytimg.com/vi/selected123/0.jpg'});
    for (const key of ['upload', 'videoAudio', 'explicit']) expect(requests[3].searchParams.has(key)).toBe(false);
  } finally {
    globalThis.fetch = original;
  }
});

test('InnerTube rejects mismatched player IDs before CDN access and respects skipped clients', async () => {
  const original = globalThis.fetch;
  const requests: string[] = [];
  try {
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
      requests.push(String(input));
      if (String(input).includes('/visitor_id')) return Response.json({responseContext:{visitorData:'test'}});
      return Response.json({
        playabilityStatus:{status:'OK'}, videoDetails:{videoId:'otherSong12', author:'Alice - Topic'},
        streamingData:{adaptiveFormats:[{url:'https://audio.googlevideo.com/song', itag:251, mimeType:'audio/webm'}]},
      });
    }, {preconnect: original.preconnect});
    expect(await resolveFastAudio('selected123')).toBeNull();
    expect(requests.some(url => url.includes('/player'))).toBe(true);
    expect(requests.some(url => url.includes('googlevideo.com'))).toBe(false);
    requests.length = 0;
    expect(await resolveStream('selected123', {skipClients:['VISIONOS','IOS']})).toBeNull();
    expect(requests).toHaveLength(0);
  } finally {
    globalThis.fetch = original;
  }
});

test('CDN refusal retries the same audio URL at a smaller range and validates bounds', async () => {
  const { streamMedia } = await import('../server/proxy.ts');
  const original = globalThis.fetch;
  const url = 'https://audio.googlevideo.com/media?mime=audio&c=IOS';
  const seen: string[] = [];
  const read = (start: number) => streamMedia({
    req: { header: () => 'bytes=' + start + '-', raw: {signal: new AbortController().signal} },
    body: (_: unknown, status: number) => new Response(null, {status}),
  }, url, 4194304);
  try {
    let invalid = '';
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(url);
      const range = new Headers(init?.headers).get('Range')!;
      seen.push(range);
      const [start,end] = range.slice(6).split('-').map(Number);
      if (end - start >= 1048576) return new Response(null, { status: 403 });
      return new Response(new Uint8Array(1048576), {status:206,headers:{
        'Content-Range':invalid || 'bytes ' + start + '-' + end + '/4194304',
        'Content-Length':'1048576',
      }});
    }, {preconnect: original.preconnect});
    expect((await read(0)).status).toBe(206);
    expect(seen.at(-1)).toBe('bytes=0-1048575');
    seen.length = 0;
    expect((await read(1048576)).status).toBe(206);
    expect(seen).toEqual(['bytes=1048576-2097151']);
    for (const bounds of ['0-1048576/4194304','0-1048575/4194305','0-1023/4194304']) {
      invalid = 'bytes ' + bounds;
      expect((await read(0)).status).toBe(502);
    }
  } finally { globalThis.fetch = original; }
});
