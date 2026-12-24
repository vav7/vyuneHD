import { afterEach, expect, test } from 'bun:test';
import {
  evaluateSaavnCandidates, findSaavnMatch, mapSaavnTrack, saavnDetails, saavnSearch, saavnStreamUrl,
} from '../server/saavn.ts';

const artists = ['Shashwat Sachdev', 'Arijit Singh', 'Irshad Kamil'];
const target = {
  title: 'Gehra Hua', artist: artists.join(', '), durationSec: 362, album: 'Dhurandhar',
};
const album = {
  id: '1gHtmQ3x', title: target.title, album: target.album, artists, duration: 362,
  explicit: false, streamUrl: 'https://fixture.invalid/album',
};
const single = {
  ...album, id: 'YiVML4Zo', album: 'Gehra Hua (From "Dhurandhar")', title: 'Gehra Hua (From "Dhurandhar")',
};
const wrong = [
  { ...album, id: 'festival', album: 'Dhurandhar (Live)' },
  { ...album, id: 'concert1', title: 'Gehra Hua (Live-in-Concert)' },
  { ...album, id: '6Hz2xtPI', album: 'Gehra Hua', artists: ['Maahi', artists[0], 'Godswill Mergulhao'], duration: 243 },
  { ...album, id: 'ermgiubv', title: 'Gehra Hua Eclipsa Audio', duration: 365 },
];

function* permutations<T>(rows: T[]): Generator<T[]> {
  if (!rows.length) yield [];
  for (const [i, row] of rows.entries()) {
    for (const rest of permutations(rows.filter((_, index) => index !== i))) yield [row, ...rest];
  }
}

test('album and single survive all 720 Saavn result orders', () => {
  const winner = evaluateSaavnCandidates([album, single], target)?.id;
  expect([album.id, single.id]).toContain(winner);
  for (const rows of permutations([...wrong, album, single])) {
    expect(evaluateSaavnCandidates(rows, target)?.id).toBe(winner);
  }
});

test('film cut recovery never relaxes hard conflicts', () => {
  const video = { ...target, durationSec: 240, isVideo: true };
  for (const row of [...wrong, { ...album, edition: 'Live' }, { ...album, subtitle: 'Live at Wembley' }]) {
    expect(evaluateSaavnCandidates([row], target)).toBeNull();
    expect(evaluateSaavnCandidates([row], video)).toBeNull();
  }
  expect(evaluateSaavnCandidates([album], { ...video, isExplicit: true })).toBeNull();
  expect(evaluateSaavnCandidates([...wrong, album], video)?.id).toBe(album.id);
});

const raw = {
  id: 'saavn001', title: 'Blue Sun', language: 'english',
  more_info: {
    duration: '6:02', album: 'South', encrypted_media_url: 'fixture',
    artistMap: {
      primary_artists: [{ name: 'Violet Current', id: 'artist1' }],
      artists: [{ name: 'River', id: 'artist2', role: 'singer' }],
    },
  },
};
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
function respond(handler: (params: URLSearchParams) => unknown) {
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    return Response.json(await handler(new URL(String(input)).searchParams));
  }, { preconnect: originalFetch.preconnect });
}

test('Saavn parses clock, preserves artist IDs and roles, and distinguishes unknown from clean', () => {
  const track = mapSaavnTrack(raw)!;
  expect(track.duration).toBe(362);
  expect(track.artistIds).toEqual(['artist1']);
  expect(track.saavnCredits).toContainEqual({ name: 'River', id: 'artist2', role: 'singer' });
  expect(track.artists).toEqual(['Violet Current']);
  expect(track.explicit).toBeUndefined();
  expect(mapSaavnTrack({ ...raw, explicit_content: '0' })?.explicit).toBe(false);
});

test('details validate returned provider ID before caching', async () => {
  respond(() => ({ songs: [raw] }));
  expect(await saavnDetails('saavn002')).toBeNull();
  respond(() => ({ songs: [raw, { ...raw, id: 'saavn002' }] }));
  const details = await saavnDetails('saavn002');
  expect(details?.id).toBe('saavn002');
  details!.streamUrl = 'https://fixture.invalid/song';
  const request = { id: 'saavn002', title: 'Blue Sun', artists: ['Violet Current'], duration: 362 };
  expect((await saavnStreamUrl(request))?.url).toBe(details!.streamUrl);
  expect(await saavnStreamUrl({ ...request, artists: ['Someone Else'] })).toBeNull();
});

test('Saavn search retains separate provider IDs and excludes playback credentials', async () => {
  respond(() => ({ results: [raw, raw, { ...raw, id: 'saavn003' }] }));
  const results = await saavnSearch('Blue Sun');
  expect(results.map(row => row.id)).toEqual(['saavn001', 'saavn003']);
  for (const key of ['encrypted', 'decrypted', 'streamUrl', 'streams']) expect(results[0]).not.toHaveProperty(key);
});

test('ranking pools completed batches and isolates language and ISRC cache keys', async () => {
  const artist = 'Violet Current';
  const options = { duration: 362, album: 'South', language: 'english', isrc: 'USAAA2400001' };
  const strong = { ...raw, more_info: { ...raw.more_info, isrc: options.isrc } };
  const weak = { ...raw, id: 'saavn004', more_info: { ...raw.more_info, duration: '360', album: 'North' } };
  respond(async params => {
    if (params.get('q')?.toLowerCase().includes('violet')) return { results: [weak] };
    await Bun.sleep(20);
    return { results: [strong] };
  });
  expect((await findSaavnMatch(raw.title, artist, options))?.id).toBe(strong.id);
  expect(await findSaavnMatch(raw.title, artist, { ...options, language: 'spanish' })).toBeNull();
  expect(await findSaavnMatch(raw.title, artist, { ...options, edition: 'Live' })).toBeNull();
  expect(await findSaavnMatch(raw.title, artist, { ...options, subtitle: 'Live at Wembley' })).toBeNull();
  expect((await findSaavnMatch(raw.title, artist, { ...options, isrc: 'USAAA2400002' }))?.id).not.toBe(strong.id);
});

test('an unfinished query cannot block a completed batch or populate the decision cache', async () => {
  const title = 'Ivory';
  const options = { duration: 362, album: 'South' };
  let delayed = true;
  respond(async params => {
    if (params.get('q')?.toLowerCase().includes('violet')) {
      if (delayed) await Bun.sleep(500);
      return { results: [{ ...raw, title }] };
    }
    return { results: [{ ...raw, title, id: 'saavn005', more_info: { ...raw.more_info, duration: '360' } }] };
  });
  const start = Date.now();
  const selected = await findSaavnMatch(title, 'Violet Current', { ...options, deadline: start + 100 });
  expect(Date.now() - start).toBeLessThan(400);
  expect(selected?.id).toBe('saavn005');
  delayed = false;
  expect((await findSaavnMatch(title, 'Violet Current', options))?.id).toBe(raw.id);
});
