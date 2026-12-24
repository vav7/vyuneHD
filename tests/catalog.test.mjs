import assert from 'node:assert/strict';
import { mergeCatalog, catalog, playbackIdentity, allowedVersion, clean } from '../server/catalog.ts';
import { normalizeTrack, splitArtists } from '../server/normalize.ts';
import { lyricsfile } from '../server/lyrics/providers/lrclib.ts';
import { PROVIDERS } from '../server/lyrics/providers/index.ts';
import { toTtml } from '../server/lyrics/toTtml.ts';
import { parseTTML } from '../server/lyrics/parse/ttml.ts';
import { hasWordSync } from '../server/lyrics/model.ts';
import { warmOpening, streamMedia } from '../server/proxy.ts';
import { wsy } from '../server/lyrics/providers/petitlyrics.ts';
import { richsync } from '../server/lyrics/providers/musixmatch.ts';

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
assert.deepEqual(
  mergeCatalog([
    { ...t, title: 'Rain', isrc: 'IN001' },
    { ...t, title: 'Rain' },
    { ...t, title: 'Rain (slowed)' },
    { ...t, title: 'Rain (edit)', isrc: 'IN001' },
  ]).map(row => row.title),
  ['Rain', 'Rain (edit)'],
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
        results: [{ kind: 'song', trackName: 'Rain', artistName: a.name, trackId: 999, trackTimeMillis: 160000 }],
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

assert.deepEqual(splitArtists('Hall & Oates x A • B with C ft. D; Brooks & Dunn'),
  ['Hall & Oates','A','B','C','D','Brooks & Dunn']);
const { officialVideo } = await import('../server/yt.ts');
const mv = {id:'official', title:'Singer — Blue / Hour (Official Music Video)', channel:'Sony Music India', duration:203};
const choose = v => officialVideo([v], 'Blue; Hour (From "Film")', 'Singer', 180);
assert.equal(choose(mv),mv);
for (const channel of ['Singer - Topic','Sony Music India Fan','Random']) assert.equal(choose({...mv,channel}),null);
for (const extra of ['Live','Lyrics','Sped-Up','Trailer','Behind the Scenes']) assert.equal(choose({...mv,title:mv.title+' '+extra}),null);
assert.equal(choose({...mv,duration:32}),null);

const film = 'Zindagi Na Milegi Dobara';
const song = {id:'video',title:'Senorita Full Video Song | ' + film,channel:'T-Series',duration:232};
const pick = v => officialVideo([v], 'Senorita', 'Farhan Akhtar', 230, film);
assert.equal(pick(song), song);
const verified = {...song, channel: 'Studio', verified: true};
assert.equal(pick(verified), verified);
assert.equal(pick({...verified, title: 'Senorita Official Video'}), null);
for (const term of ['Jukebox', 'Karaoke', 'Audio', 'Remix', 'Reaction', 'Slowed', 'Reverb', 'Shorts', 'Cover', 'Mashup', 'Teaser'])
  assert.equal(pick({...verified, title: song.title + ' ' + term}), null);
assert.equal(pick({...song, channel:'T-Series Fan'}), null);
assert.equal(pick({...song, title:'Different Song | ' + film}), null);
assert.equal(pick({...song, title:song.title + ' Lyrical'}), null);
const ensemble = {...song, title:'Senorita', channel:'One & Farhan Akhtar', artists:['One','Farhan Akhtar'],
  artistIds:['UC1','UC2'], musicVideoType:'MUSIC_VIDEO_TYPE_OMV'};
assert.equal(pick(ensemble), ensemble);
assert.equal(pick({...ensemble, musicVideoType:'MUSIC_VIDEO_TYPE_UGC'}), null);

assert.deepEqual(wsy('MHDROBJT\0MLRCOBJT<invalid'), []);
assert.deepEqual(wsy('<broken>'), []);
assert.equal(wsy('<line><word><wordstring>Hi</wordstring><starttime>0</starttime><endtime>200</endtime></word></line>')[0].text[0].text, 'Hi');

const {clampLines} = await import('../server/lyrics/toTtml.ts');
const timings = clampLines([
  {timestamp:0,endtime:4700,text:[{timestamp:0,endtime:1500},{timestamp:900,endtime:4200}]},
  {timestamp:1800,endtime:8000,text:[{timestamp:1800,endtime:8000}]}
], true);
assert.equal(timings[0].endtime,1800);
assert.equal(timings[0].text[0].endtime,900);
assert.equal(timings[0].text[1].endtime,1780);
assert.equal(timings[1].text[0].endtime,3200);

const {deezerRecording} = await import('../server/catalog.ts');
const lead = {name:'Violet Current', id:114};
const duet = {id:444,title:'Blue Hour',artist:lead,duration:180,album:{id:88,title:'Nightfall'}};
const full = {...duet,isrc:'GBABC1234567',contributors:[lead,{id:115,name:'Second Voice'}]};
try {
  globalThis.fetch = async url => {
    if (url.includes('itunes')) return Response.json({results:[]});
    if (url.includes('lrclib')) return Response.json([{trackName:duet.title,artistName:lead.name,plainLyrics:'Stay until the sun returns'}]);
    if (url.includes('search/track?q=Blue%20Hour%20Violet%20Current')) return Response.json({data:[{...duet,contributors:full.contributors}]});
    if (url.endsWith('/track/444')) return Response.json(full);
    if (url.includes('/related')) return Response.json({data:[{id:116}]});
    if (url.includes('/116/top')) return Response.json({data:[{...duet,id:451,title:'Next song'}]});
    if (url.includes('/top')) return Response.json({data:[duet,{...duet,title:'Blue Hour (slowed)'}]});
    return Response.json({data:url.includes('search/track') ? [duet] : []});
  };
  const input = {title:duet.title,artist:lead.name + ', Second Voice',album:duet.album.title,duration:186};
  assert.equal(await deezerRecording({...input, album:undefined}),null);
  assert.equal((await deezerRecording(input)).isrc,full.isrc);
  assert.equal(await deezerRecording({...input,duration:187}),null);
  const {rows} = await catalog('until the sun');
  assert.equal(rows.find(r=>r.track).track.lyricMatch,'Stay until the sun returns');
  assert.deepEqual(rows.flatMap(r=>r.track?[r.track.title]:[]), ['Blue Hour']);
  assert.deepEqual(rows.flatMap(r=>r.item?[r.item.id]:[]), ['dz:114','dz:115','dz:88']);
} finally { globalThis.fetch = original; }

// All-caps legitimate titles >= 16 chars are kept, packaged Apple+Deezer tracks merge,
// and Deezer relevance beats raw global rank for partial/multi-word queries.
assert.equal(clean('BOHEMIAN RHAPSODY'), true);
assert.equal(clean('TWENTY ONE PILOTS'), true);
assert.equal(clean('Song (Slowed + Reverb)'), false);

const mergedCrossCatalog = mergeCatalog([
  {
    id: 'dz:10001', source: 'deezer', title: 'Kesariya', artists: ['Pritam', 'Arijit Singh'],
    artistIds: ['dz:10', 'dz:11'], duration: 268, rank: 900000,
  },
  {
    id: 'apple:10002', appleMusicId: '10002', source: 'apple', title: 'Kesariya (From "Brahmastra")',
    artists: ['Pritam', 'Arijit Singh'], artistIds: [], duration: 268, genre: 'Bollywood', year: 2022,
  },
]);
assert.equal(mergedCrossCatalog.length, 1);
assert.equal(mergedCrossCatalog[0].appleMusicId, '10002');
assert.deepEqual(mergedCrossCatalog[0].artistIds, ['dz:10', 'dz:11']);

try {
  globalThis.fetch = async (url) => {
    if (url.includes('itunes')) return Response.json({ results: [] });
    if (url.includes('search/track')) {
      return Response.json({
        data: [
          { id: 20001, title: 'Mega Hit Song', artist: { id: 50, name: 'Popular Artist' }, rank: 9999999, duration: 200 },
          { id: 20002, title: 'Midnight Mirage', artist: { id: 51, name: 'Indie Act' }, rank: 12000, duration: 210 },
        ],
      });
    }
    return Response.json({ data: [] });
  };
  const rankedRes = await catalog('midnight mirag');
  assert.equal(rankedRes.rows[0].track.id, 'dz:20002');
} finally { globalThis.fetch = original; }

const deduped = mergeCatalog([
  { id: 'apple:1', appleMusicId: '1', source: 'apple', title: 'Raanjhan', artists: ['Parampara Tandon', 'Sachet Tandon'], duration: 240, isrc: 'IN001' },
  { id: 'dz:1', source: 'deezer', title: 'Raanjhan (From "Do Patti")', artists: ['Sachet Tandon', 'Parampara Tandon'], duration: 240, isrc: 'IN002' },
  { id: 'dz:2', source: 'deezer', title: 'Raanjhan (Acoustic)', artists: ['Parampara Tandon'], duration: 210, isrc: 'IN003' },
  { id: 'dz:3', source: 'deezer', title: 'Gehra Hua', artists: ['Maahi', 'Shashwat Sachdev'], duration: 243, isrc: 'IN004' },
  { id: 'apple:2', appleMusicId: '2', source: 'apple', title: 'Gehra Hua', artists: ['Shashwat Sachdev', 'Arijit Singh'], duration: 362, isrc: 'IN005' },
]);
assert.deepEqual(deduped.map(t => t.id), ['dz:1', 'dz:2', 'dz:3', 'apple:2']);
assert.equal(deduped[0].appleMusicId, '1');

const { pickThumb } = await import('../server/yt.ts');
assert.equal(
  pickThumb([
    { url: 'https://lh3.googleusercontent.com/cover=w120-h120-l90-rj', width: 120, height: 120 },
    { url: 'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg', width: 480, height: 360 },
  ], 'original'),
  'https://lh3.googleusercontent.com/cover=w1080-h1080-l90-rj',
);
assert.equal(
  pickThumb([{ url: 'https://i.ytimg.com/vi/abc12345678/mqdefault.jpg', width: 320, height: 180 }], 'original'),
  'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
);
