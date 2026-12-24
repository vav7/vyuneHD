import { expect, test } from 'bun:test';
import { recordingEligibility, rankEligibleRecordings } from '../server/match.ts';
import { studioSongs } from '../server/audio.ts';

const artists = ['Shashwat Sachdev', 'Arijit Singh', 'Armaan Khan', 'Irshad Kamil'];
const target = { title: 'Gehra Hua (From "Dhurandhar")', artist: artists.join(', '), durationSec: 362 };
const album = { id: '1gHtmQ3x', title: 'Gehra Hua', artists, duration: 362, album: 'Dhurandhar' };
const single = { ...album, id: 'YiVML4Zo', title: target.title, album: target.title };
const bad = [
  { ...album, id: 'album-live', album: 'Dhurandhar (Live)' },
  { ...album, id: 'concert', title: 'Gehra Hua (Live-in-Concert)' },
  { ...album, id: '6Hz2xtPI', artists: ['Maahi', artists[0], 'Godswill Mergulhao'], duration: 243 },
  { ...album, id: 'ermgiubv', title: 'Gehra Hua Eclipsa Audio', duration: 365 },
];

function* permutations<T>(rows: T[]): Generator<T[]> {
  if (!rows.length) yield [];
  for (const row of rows) {
    for (const rest of permutations(rows.filter(r => r !== row))) yield [row, ...rest];
  }
}

test('InnerTube studio selector picks the same master across all 720 provider orderings', () => {
  const winners = new Set<string>();
  for (const order of permutations([single, album, ...bad])) {
    winners.add(studioSongs(order, target.title, target.artist, '', 362)[0]?.id);
  }
  expect([...winners]).toEqual([album.id]);
});

test('short film runtime never authorizes a different singer or edition', () => {
  const film = { ...target, durationSec: 240, isVideo: true };
  for (const row of bad) {
    expect(studioSongs([row], target.title, target.artist, '', 240, null, true)).toEqual([]);
  }
  expect(recordingEligibility(album, film).ok).toBe(true);
  expect(recordingEligibility({ ...album, explicit: false }, { ...film, isExplicit: true }).ok).toBe(false);
  expect(recordingEligibility(album, { ...film, isVideo: false }).ok).toBe(false);
});

test('hard conflicts apply before ranking, even with identical timing', () => {
  for (const change of [
    { artists: ['Unrelated'] }, { artists: ['Shashwat Sachdev', 'Other Singer'] },
    { duration: 440 }, { title: 'Gehra Hua|Live' }, { subtitle: 'Live at Wembley' },
    { edition: 'Acoustic' }, { album: 'Dhurandhar 2' }, { title: 'Gehra Hua (Radio Edit)' },
    { language: 'Tamil' }, { isrc: 'INAAA2600001' },
  ]) expect(recordingEligibility({ ...album, ...change }, { ...target, language: 'Hindi', isrc: 'INAAA2600002' }).ok).toBe(false);
  expect(recordingEligibility(album, { ...target, title: 'Gehra Hua | Live' }).ok).toBe(false);
  expect(recordingEligibility(album, { ...target, title: 'Gehra Hua | From "Dhurandhar 2"' }).ok).toBe(false);
  expect(recordingEligibility({ ...album, title: "Live While We're Young" }, { ...target, title: "Live While We're Young" }).ok).toBe(true);
  expect(recordingEligibility({ ...album, duration: 0, album: '' }, target).ok).toBe(false);
});

test('unknown edit cannot choose between conflicting alternatives', () => {
  expect(rankEligibleRecordings([{ ...album, explicit: true }, { ...single, explicit: false, title: album.title, album: album.album }], target)).toEqual([]);
});
