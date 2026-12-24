import { expect, test } from 'bun:test';
import {
  normalizeIsrc,
  recordingCompatibility,
  recordingTitleKey,
  type RecordingEvidence,
} from '../server/match.ts';

const song = { title: 'Rain', artists: ['Alice'], duration: 200 };
const code = 'INABC2500001';
function pair(a: RecordingEvidence, b: RecordingEvidence, ok: boolean) {
  for (const [one, two] of [
    [a, b],
    [b, a],
  ]) {
    const result = recordingCompatibility(one, two);
    expect(result.ok, JSON.stringify({ one, two, reason: result.reason })).toBe(ok);
  }
}

test('valid ISRCs survive separators but never conceal another take', () => {
  expect(normalizeIsrc(' in-abc-25-00001 ')).toBe(code);
  for (const invalid of [undefined, 'IN001', '1NABC2500001', 'INABC250000X'])
    expect(normalizeIsrc(invalid)).toBeNull();
  const a = { ...song, isrc: code };
  for (const changed of [
    { isrc: 'INABC2500002' },
    { title: 'Rain (Live)' },
    { album: 'Songs (Live)' },
    { title: 'Rain | Eclipsa' },
    { title: 'Rain (Radio Edit)' },
    { subtitle: 'Re-recorded' },
    { title: 'Rain (feat. Bob)' },
    { edition: 'Acoustic' },
    { duration: 207 },
  ])
    pair(a, { ...a, ...changed }, false);
  pair({ ...a, explicit: true }, { ...a, explicit: false }, false);
  pair({ ...a, language: 'Hindi' }, { ...a, language: 'Punjabi' }, false);
});

test('runtime must be independently supported beyond three seconds or when missing', () => {
  for (const duration of [0, 204, 206]) {
    pair(song, { ...song, duration }, false);
    pair({ ...song, album: 'Winter' }, { ...song, album: 'Winter', duration }, true);
    pair({ ...song, isrc: code }, { ...song, duration, isrc: code }, true);
  }
  pair(song, { ...song, duration: 203 }, true);
  pair({ ...song, isrc: 'bad' }, { ...song, isrc: 'also bad' }, true);
  pair(song, { ...song, isVideo: true, duration: 240 }, false);
  pair(song, { ...song, explicit: true }, false);
});

test('matching performer sets and IDs are independent of order and role-only contributors', () => {
  const a = { ...song, source: 'deezer', artists: ['Alice', 'Bob'], artistIds: ['dz:1', 'dz:2'] };
  pair(a, { ...a, artists: ['Bob', 'Alice'], artistIds: ['dz:2', 'dz:1'] }, true);
  pair(a, { ...a, artists: ['Bob', 'Alice'] }, false);
  pair(a, { ...a, source: 'apple', artistIds: ['itunes:8', 'itunes:9'] }, true);
  pair(a, { ...a, artists: ['Eve', 'Bob'] }, false);
  const writer = { name: 'Composer', roles: ['Composer'] };
  const credits = (name: string) => [writer, { name, roles: ['Main'] }];
  pair({ ...song, artistCredits: credits('Alice') }, { ...song, artistCredits: credits('Bob') }, false);
  pair({ ...song, artistCredits: credits('Alice') }, song, true);
  pair({ ...song, artistCredits: [writer] }, { ...song, artistCredits: [writer] }, false);
  pair({ ...song, artists: ['One & Two'] }, { ...song, artists: ['One', 'Two'] }, false);
  pair({ ...song, artists: ['One &amp; Two'] }, { ...song, artists: ['One & Two'] }, true);
});

test('Unicode, sequel and named take evidence survive title indexing', () => {
  const named = (title: string) => ({ ...song, title });
  expect(recordingTitleKey(named('Rain (From "Clouds")'))).toBe(recordingTitleKey(song));
  expect(recordingTitleKey(named('सफर'))).not.toBe(recordingTitleKey(named('सफ़र')));
  pair(named('सफर'), named('सफ़र'), false);
  pair(named('सफ़र'), named('सफ़र'), true);
  pair(named('Rain (From "Clouds")'), named('Rain (From "Clouds 2")'), false);
  pair(named('Rain | Clouds'), named('Rain | Clouds 2'), false);
  pair(named('Rain | From "Sunset"'), named('Rain | From "Sunrise"'), false);
  pair(named('Rain (Hindi)'), named('Rain (Tamil)'), false);
  pair({ ...song, album: 'Live at Wembley' }, { ...song, album: 'Live at The Bowl' }, false);
  pair(named('Rain (Part 1)'), named('Rain (Part 2)'), false);
  pair(named('Rain (Orchid Remix)'), named('Rain (Harbor Remix)'), false);
  pair(named('Rain (Live at Glastonbury)'), named('Rain (Live at Wembley)'), false);
  pair(named('Live While We Are Young'), named('Live While We Are Young (Official Audio)'), true);
});
