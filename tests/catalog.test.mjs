import assert from 'node:assert/strict';
import { mergeCatalog, catalog, playbackIdentity, allowedVersion } from '../server/catalog.js';
import { normalizeTrack, splitArtists } from '../server/normalize.js';
import { lyricsfile } from '../server/lyrics/providers/lrclib.js';
import { PROVIDERS } from '../server/lyrics/providers/index.js';
import { toTtml } from '../server/lyrics/toTtml.js';
import { parseTTML } from '../server/lyrics/parse/ttml.js';
import { hasWordSync } from '../server/lyrics/model.js';
import { warmOpening, streamMedia } from '../server/proxy.js';
import { wsy } from '../server/lyrics/providers/petitlyrics.js';
import { richsync } from '../server/lyrics/providers/musixmatch.js';

const filtered = lyricsfile({lines:[
  {text:'first',start_ms:2000}, {text:'invalid'}, {text:'second',start_ms:3500}
]});
assert.equal(filtered[0].endtime,3500);
assert.match(toTtml({lines:[{...filtered[0],endtime:NaN}]}), /end="00:00:02\.001"/);
assert.equal(new Set(PROVIDERS.map((p) => p.id)).size, 18);
assert.deepEqual(splitArtists('Vishal & Shekhar feat. KK, Arijit Singh × Above & Beyond'), [
  'Vishal & Shekhar',
  'KK',
  'Arijit Singh',
  'Above & Beyond',
]);
const t = normalizeTrack({
  artists: ['KK', 'Above & Beyond'],
  artistIds: ['UC1'],
  album: 'Duets',
  albumId: 'MPRE1',
  duration: 183,
});
assert.deepEqual(t.artistCredits, [
  { name: 'KK', id: 'UC1' },
  { name: 'Above & Beyond', id: null },
]);
assert.deepEqual(t.album, { title: 'Duets', id: 'MPRE1' });
assert.equal(
  mergeCatalog([
    { ...t, title: 'Rain', isrc: 'IN001' },
    { ...t, title: 'Rain' },
    { ...t, title: 'Rain (slowed)' },
    { ...t, title: 'Rain (edit)', isrc: 'IN001' },
  ]).length,
  1,
);
const lines = lyricsfile(`version: "1.0"
lines:
  - text: "One two"
    start_ms: 0
    end_ms: 1600
    words:
      - {text: "One ", start_ms: 0, end_ms: 810}
      - {text: "two", start_ms: 810, end_ms: 1600}
`);
assert.ok(hasWordSync({ lines }));
lines[0].translation = 'A & B <C>';
lines[0].romanizedText = 'one two';
const parsed = parseTTML(toTtml({ lines }));
assert.equal(parsed.lines[0].translation, lines[0].translation);
assert.equal(parsed.lines[0].text[1].timestamp, 810);
assert.equal(
  wsy(
    '<doc><line><word><wordstring>Sing</wordstring><starttime>123</starttime><endtime>321</endtime></word></line></doc>',
  )[0].endtime,
  321,
);
assert.equal(richsync('[{"ts":1,"te":2,"l":[{"o":0,"c":"Hi"}]}]')[0].timestamp, 1000);
const original = globalThis.fetch;
try {
  const a = { name: 'Arijit Singh', id: 123, picture_xl: 'portrait' };
  const song = { title: 'Rain', artist: a, id: 567, duration: 160 };
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    if (url.includes('itunes'))
      return Response.json({
        results: [{ kind: 'song', trackName: 'Rain', artistName: a.name, trackId: 999 }],
      });
    return Response.json({
      data: url.includes('search/artist') ? [a] : url.includes('/top') ? [song] : [],
    });
  };
  const [result] = await Promise.all([catalog('arijit singh'), catalog('arijit singh')]);
  assert.equal(calls, 5);
  assert.equal(result.rows[0].item.title, a.name);
  assert.equal(result.rows[1].track.appleMusicId, '999');
  assert.equal(result.rows.length, 2);
  const url = 'https://test.googlevideo.com/audio?mime=audio';
  const load = () =>
    new Response(new Uint8Array(262144), {
      status: 206,
      headers: { 'Content-Range': 'bytes 0-262143/500000', 'Content-Type': 'audio/webm' },
    });
  await warmOpening({ url }, load);
  const response = await streamMedia({ req: { header: () => undefined, raw: {} } }, url, 500000);
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes 0-262143/500000');
  assert.equal(response.headers.get('content-length'), '262144');
  assert.equal((await response.arrayBuffer()).byteLength, 262144);
} finally {
  globalThis.fetch = original;
}
console.log('Catalog, linked credits, lyric formats and opening cache passed');

const upload = await playbackIdentity({id:'01234567890', title:'Song (Slowed + Reverb)',artist:'Singer',duration:250,upload:true});
assert.equal(upload.title,'Song');
assert.equal(upload.durationSec,0);
for (const term of ['slowed','reverb','8d','nightcore','sped up','mashup','cover','remix','fan made','status','shorts','karaoke','lyrical']) {
  assert.equal(allowedVersion('Song '+term,'Song'),false);
  assert.equal(allowedVersion('Song '+term,'Song ('+term+')'),true);
}
