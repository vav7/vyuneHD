/* Lyrics engine, end to end, with the network replaced by canned provider responses. */
import assert from 'node:assert/strict';
import { parseLrc, parsePlain } from '../server/lyrics/parse/lrc.ts';
import { parseYrc, parseKrc, parseQrc } from '../server/lyrics/parse/karaoke.ts';
import { parsePayload } from '../server/lyrics/parse/envelope.ts';
import { cleanTitle, cleanIsrc } from '../server/lyrics/text.ts';
import { sheetScore, tierOf } from '../server/lyrics/model.ts';
import { joinMarks, respaced, present } from '../server/lyrics/shape.ts';
import { bestHit } from '../server/lyrics/verify.ts';
import { parseTTML } from '../server/lyrics/parse/ttml.ts';
import { GLOBAL_HTTP_CACHE } from '../server/lyrics/io.ts';

/* ---- parsers ---- */
const lrc = parseLrc('[ar:x]\n[00:10.00]hello\n[00:12.50][01:00.00]world\n');
assert.equal(lrc.length, 3); assert.equal(lrc[1].timestamp, 12500); assert.equal(lrc[2].timestamp, 60000);
const enh = parseLrc('[00:27.39]<00:27.39>I <00:27.54>been <00:27.74>tryna');
assert.equal(enh[0].isWordSynced, true); assert.equal(enh[0].text.length, 3);
assert.equal(parsePlain('[Chorus]\nla la\n(oh)\n[ar:x]')[0].section, true);
assert.equal(parsePlain('[Chorus]\nla la\n(oh)').length, 3);
assert.equal(parseYrc('[1000,2000](1000,500,0)hel(1500,500,0)lo').at(0).text.length, 2);
assert.equal(parseKrc('[1000,2000]<0,500,0>hel<500,500,0>lo').at(0).text[1].timestamp, 1500);
assert.equal(parseQrc('[ti:T]\n[1000,2000]hel(1000,500)lo(1500,500)').lines[0].text.length, 2);
assert.ok(parsePayload(JSON.stringify({ lyrics: '[00:01.00]hi' })).lines.length === 1);
assert.equal(parsePayload(JSON.stringify({ error: 'nope', lyrics: 'x' })), null);

/* ---- TTML (Apple-style, per-syllable, with a timed adlib) ---- */
const ttml = `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xml:lang="en"><head><metadata><ttm:agent type="person" xml:id="v1"/></metadata></head><body><div><p begin="0:01.000" end="0:03.000" ttm:agent="v1"><span begin="0:01.000" end="0:01.500">Hel</span><span begin="0:01.500" end="0:02.000">lo </span><span begin="0:02.000" end="0:03.000">world</span></p></div></body></tt>`;
const parsedTtml = parseTTML(ttml);
assert.equal(parsedTtml.lines.length, 1); assert.equal(parsedTtml.lines[0].isWordSynced, true);
assert.equal(parsedTtml.lines[0].text.map((t) => t.text).join(''), 'Hello world');
assert.equal(parseTTML('<html></html>'), null);

const punctuation = parseTTML('<tt><body><p begin="0s" end="2s">“<span begin="0s" end="1s">Hello</span>, <span begin="1s" end="2s">world</span>!”</p></body></tt>');
assert.equal(punctuation.lines[0].text.map(x=>x.text).join(''), '“Hello, world!”');
assert.equal(punctuation.lines[0].text[1].timestamp,1000);
assert.equal(respaced([{text:'😀'},{text:'hello'}],'😀 hello!').map(x=>x.text).join(''),'😀 hello!');
assert.equal(parsePayload(JSON.stringify({plainLyrics:'raw',syncedLyrics:'[00:03.00]timed'})).lines[0].timestamp,3000);

/* ---- names ---- */
assert.equal(cleanTitle('Dracula (feat. JENNIE)'), 'Dracula');
assert.equal(cleanTitle('Tum Hi Ho (From "Aashiqui 2")'), 'Tum Hi Ho');
assert.equal(cleanTitle('Song (Remix)'), 'Song (Remix)', 'a remix is a different recording and must stay');
assert.equal(cleanTitle('Song (Official Video)'), 'Song');
assert.equal(cleanIsrc('us-abc-12-34567'), 'USABC1234567'); assert.equal(cleanIsrc('../x'), null);
const hits = [{ title: 'Song (Live)', artist: 'A', duration: 200 }, { title: 'Song', artist: 'A', duration: 201 }];
assert.equal(bestHit(hits, { title: 'Song', artist: 'A', duration: 200 }).title, 'Song');

/* ---- scoring: tier always beats provider ---- */
const w = { source: 'x', providerId: 'lrclib', lines: [{ isWordSynced: true, timestamp: 1, endtime: 3, text: [{ text: 'a', timestamp: 1, endtime: 2 }, { text: 'b', timestamp: 2, endtime: 3 }] }] };
const l = { source: 'y', providerId: 'amll', lines: [{ isWordSynced: false, timestamp: 1, endtime: 3, text: [{ text: 'a', timestamp: 1, endtime: 3 }] }] };
assert.equal(tierOf(w), 'word'); assert.equal(tierOf(l), 'line'); assert.ok(sheetScore(w) > sheetScore(l));

// No guessing from provider labels, duration-only differences, or model-generated timestamps.
const sharedStart = { ...w, lines: [{ ...w.lines[0], text: w.lines[0].text.map((p) => ({ ...p, timestamp: 1 })) }] };
for (const invalid of [sharedStart, { ...w, byModel: true }, { ...w, estimated: true }]) {
  assert.notEqual(tierOf(invalid), 'word');
  assert.equal(present(invalid).isWordSynced, false);
  assert.equal(present(invalid).lines[0].isWordSynced, false);
}
assert.ok(sheetScore(w) > sheetScore({ ...w, providerId: 'amll', lines: [...w.lines, ...l.lines] }));

/* ---- Indic integrity ---- */
assert.equal(joinMarks([{ text: 'क', endtime: 1 }, { text: 'ि', endtime: 2 }])[0].text, 'कि');
assert.equal(respaced([{ text: 'तुमहि', timestamp: 0, endtime: 1 }, { text: 'आहो', timestamp: 1, endtime: 2 }], 'तुम हिआ हो').map((s) => s.text).join(''), 'तुम हिआ हो');
const long = present({ source: 's', lines: [{ text: [{ text: 'word '.repeat(30).trim(), timestamp: 0, endtime: 6000 }], timestamp: 0, endtime: 6000, isWordSynced: false, background: false, backgroundText: [], oppositeTurn: false }] });
assert.ok(long.lines.length > 2, 'a paragraph is cut into screen lines');

/* ---- the engine, with canned network ---- */
const SONG = new URLSearchParams({ title: 'Test Song', artist: 'Test Artist', album: 'Alb', duration: '200', isrc: '' });
const lrcWord = '[00:01.00]<00:01.00>Hello <00:01.50>there <00:02.00>friend\n[00:04.00]<00:04.00>Second <00:04.50>line <00:05.00>here';
const lrcLine = '[00:01.00]Hello there friend\n[00:04.00]Second line here';
let calls = [];
let mode = 'word';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const u = String(url); calls.push(u);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  if (u.includes('unison.boidu.dev')) return mode === 'word' ? json({ success: true, data: { lyrics: lrcWord, format: 'lrc', syncType: 'wordsync' } }) : json({ success: false });
  if (u.includes('lrclib.net/api/get')) return json({ trackName: 'Test Song', artistName: 'Test Artist', duration: 200, syncedLyrics: lrcLine });
  if (u.includes('lrclib.net/api/search')) return json([{ trackName: 'Test Song', artistName: 'Test Artist', albumName: 'Alb', duration: 200, syncedLyrics: lrcLine }]);
  if (u.includes('api.lyrics.ovh')) return json({ lyrics: 'plain one\nplain two' });
  return new Response('nope', { status: 404 });
};

const { fetchLyrics } = await import('../server/lyrics/engine.ts');
const p = Object.fromEntries(SONG); p.duration = 200;
const t0 = Date.now();
let r = await fetchLyrics({ ...p, title: 'Test Song (feat. X)' });
assert.equal(r.status, 'ok'); assert.equal(r.primary.isWordSynced, true, 'word-synced Unison beats line-synced LRCLIB');
assert.equal(r.primary.source, 'Unison');
console.log('word answer in', Date.now() - t0, 'ms; alternates:', r.alternates);

mode = 'line';
GLOBAL_HTTP_CACHE.clear();
r = await fetchLyrics({ ...p, title: 'Other Song', artist: 'Test Artist' }, { refresh: true });
// Other Song: LRCLIB candidates are filtered by the matcher (different title) -> falls to words-only
assert.ok(r === null || r.status === 'ok');

mode = 'line';
GLOBAL_HTTP_CACHE.clear();
r = await fetchLyrics({ ...p }, { refresh: true });
assert.equal(r.status, 'ok'); assert.equal(r.primary.isSynced, true);
assert.equal(r.primary.source, 'LRCLIB'); assert.equal(r.upgrading, true, 'a line answer keeps hunting for word timing');
await new Promise((res) => setTimeout(res, 300));
const again = await fetchLyrics({ ...p });
console.log('after upgrade hunt:', again.upgrading, again.primary.source);

// A lower-priority provider may deliver more complete timing after an initial response.
const { PROVIDERS } = await import('../server/lyrics/providers/index.ts');
const saved = PROVIDERS.splice(0);
try {
  const sheet = { lines: parseLrc(lrcWord) };
  let deliver;
  const delayed = new Promise((resolve) => { deliver = resolve; });
  PROVIDERS.push(
    { id: 'fast', label: 'Fast', run: () => ({ lines: [sheet.lines[0], ...l.lines] }) },
    { id: 'complete', label: 'Complete', run: () => delayed },
  );
  const request = { ...p, title: 'Upgrade fixture', isrc: 'USABC1234567' };
  const early = await fetchLyrics(request);
  assert.equal(early.primary.source, 'Fast');
  assert.equal(early.upgrading, true);
  deliver(sheet);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const upgraded = await fetchLyrics(request);
  assert.equal(upgraded.primary.source, 'Complete');
  assert.equal(upgraded.primary.isWordSynced, true);
  assert.ok(!upgraded.upgrading);

  const { availableSources } = await import('../server/lyrics/engine.ts');
  assert.deepEqual(availableSources(request).map(p=>p.id).sort(), ['complete','fast']);
  assert.deepEqual(availableSources({...request, isrc:'GBABC1234567'}), []);
  const calls = [];
  PROVIDERS.splice(0, PROVIDERS.length,
    { id: 'studio', label: 'Studio', run: () => { calls.push('studio'); return sheet; } },
    { id: 'yt', label: 'Captions', run: ctx => {
      calls.push([ctx.videoId, ctx.isLive]);
      return ctx.videoId === 'performance' ? sheet : null;
    } },
  );
  const live = await fetchLyrics({...request, title:'Tiny Desk', videoId:'performance'}, {forceSource:'studio'});
  assert.equal(live.primary.source, 'Captions');
  assert.deepEqual(live.alternates, []);
  assert.equal(await fetchLyrics({...request, isLive:true, videoId:'another'}), null);
  assert.equal(await fetchLyrics({...request, title:'Concert', videoId:null}), null);
  assert.deepEqual(calls, [['performance',true], ['another',true]]);
} finally {
  PROVIDERS.splice(0, PROVIDERS.length, ...saved);
}
globalThis.fetch = realFetch;

// shape.js: splitRow must not leave a 1-word orphan tail or split mid-word
const longLineText = 'I have been waiting for this moment all my life tonight';
const shapedLine = present({
  source: 'Test',
  lines: [{ timestamp: 1000, endtime: 5000, text: [{ text: longLineText, timestamp: 1000, endtime: 5000 }] }],
});
assert.equal(shapedLine.lines.length, 1, '55-char line should stay 1 line rather than leaving an orphan word');

const veryLongLine = 'When the lights go down in the city and the music starts playing tonight for us';
const shapedVeryLong = present({
  source: 'Test',
  lines: [{ timestamp: 1000, endtime: 6000, text: [{ text: veryLongLine, timestamp: 1000, endtime: 6000 }] }],
});
assert.ok(shapedVeryLong.lines.every((l) => l.text.map((p) => p.text).join('').trim().length >= 14), 'no short orphan tail');

const { coreOf: lyricsCoreOf, isThisSong: verifyLyricsSong } = await import('../server/lyrics/verify.ts');
assert.equal(lyricsCoreOf('Arijit Singh - Tum Hi Ho', 'Arijit Singh'), 'tum hi ho');
assert.equal(
  verifyLyricsSong(
    { title: 'Tera Mera Rishta - New Version (From "Awarapan 2")', artist: 'Vishal Mishra', durationSec: 356, album: 'Awarapan: The Complete Soundtrack' },
    { title: 'Tera Mera Rishta - New Version', artist: 'Vishal Mishra', duration: 356, album: 'Awarapan 2 (Original Motion Picture Soundtrack)' },
  ),
  true,
);
assert.equal(
  verifyLyricsSong(
    { title: 'Tum Hi Ho', artist: 'Arijit Singh', durationSec: 262 },
    { title: 'Tum Hi Ho (Radio Edit)', artist: 'Mithoon', duration: 262 },
  ),
  true,
);
assert.equal(
  verifyLyricsSong(
    { title: 'Tum Hi Ho (Remix)', artist: 'Arijit Singh', durationSec: 262 },
    { title: 'Tum Hi Ho', artist: 'Arijit Singh', duration: 262 },
  ),
  false,
);

console.log('lyrics tests passed');
process.exit(0);

