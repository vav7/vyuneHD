import { expect, test } from 'bun:test';
import {
  catalog,
  catalogAlbum,
  catalogTrack,
  deezerRecording,
  mergeCatalog,
  recordingCode,
} from '../server/catalog.ts';
import { mergeSearchPages } from '../server/search-quality.ts';

const alpha = {
  id: 'dz:71601',
  source: 'deezer',
  title: 'Night Bloom',
  artists: ['Violet', 'Amber'],
  album: 'Night Bloom',
  albumId: 'dz:71601',
  trackNumber: 1,
  thumb: 'https://example.com/single.jpg',
  duration: 202,
  artistIds: ['dz:743', 'dz:744'],
  isrc: 'in-abc-25-19101',
};
const beta = {
  id: 'apple:71602',
  source: 'apple',
  title: 'Night Bloom',
  artists: ['Amber', 'Violet'],
  artistIds: ['itunes:742', 'itunes:741'],
  appleMusicId: '71602',
  album: 'Growing',
  albumId: 'apple_al:71602',
  trackNumber: 6,
  thumb: 'https://example.com/album.jpg',
  duration: 201,
  isrc: 'INABC2519101',
};
const page = (t: typeof alpha) => [{ kind: 'track', track: t }];

test('provider order and page order preserve identity, native credits and release-specific sleeves', () => {
  const saved = structuredClone([alpha, beta]);
  const [first] = mergeCatalog([alpha, beta]);
  expect(first.recordingId).toBeTruthy();
  expect(first).toMatchObject({ ...alpha, appleMusicId: '71602', isrc: 'INABC2519101' });
  expect(mergeCatalog([beta, alpha]).map((t) => t.recordingId)).toEqual([first.recordingId]);
  const pages = mergeSearchPages([page(beta), page(alpha)]);
  expect(pages).toHaveLength(1);
  expect(pages[0].track).toMatchObject({ ...beta, recordingId: first.recordingId });
  expect([alpha, beta]).toEqual(saved);
});

test('catalog and page merging agree on code conflicts, editions and missing runtime', () => {
  for (const [i, change] of [
    { isrc: 'INABC2519202' },
    { title: 'Separate (Live)' },
    { artists: ['Jade', 'Amber'] },
    { duration: 0, album: '', isrc: '' },
    { duration: 208, isrc: '' },
  ].entries()) {
    const a = { ...alpha, id: 'dz:7260' + i, title: 'Separate', isrc: 'INABC251921' + i };
    const b = { ...beta, id: 'apple:7360' + i, appleMusicId: '7360' + i, title: a.title, isrc: a.isrc, ...change };
    expect(mergeCatalog([a, b])).toHaveLength(2);
    expect(mergeSearchPages([page(a), page(b)])).toHaveLength(2);
  }
});

async function withProvider(reply: (url: string) => unknown, check: () => Promise<void>) {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => Response.json(reply(String(input))), {
      preconnect: original.preconnect,
    });
    await check();
  } finally {
    globalThis.fetch = original;
  }
}

test('lookup rejects short-title live matches, cache collisions and mismatched detail IDs', async () => {
  const base = { title: 'Bright Dawn', artist: 'Mira', duration: 192 };
  const hit = {
    id: 91601,
    title_short: base.title,
    title: 'Bright Dawn (Live)',
    artist: { id: 8, name: base.artist },
    duration: 192,
    isrc: 'INABC2519301',
  };
  await withProvider(
    (url) => (url.includes('search/track') ? { data: [hit] } : { ...hit, id: 91603 }),
    async () => {
      expect(await deezerRecording(base)).toBeNull();
      expect((await deezerRecording({ ...base, title: hit.title }))?.isrc).toBe(hit.isrc);
      expect(await deezerRecording({ ...base, title: hit.title, artist: 'Mira, Jules' })).toBeNull();
      expect(await deezerRecording({ ...base, title: hit.title, album: 'Bright Dawn (Acoustic)' })).toBeNull();
      expect(await deezerRecording({ ...base, duration: 0 }).catch(() => 'failed')).toBeNull();
      expect(await recordingCode('dz:91602')).toBeNull();
      expect(await catalogTrack('dz:91602')).toBeNull();
    },
  );
});

test('catalog details validate full metadata before enriching lyrics', async () => {
  const hit = { id: 91611, title: 'Silver Glow', artist: { id: 8, name: 'Mira' }, duration: 192 };
  await withProvider(
    (url) =>
      url.includes('search/track') ? { data: [hit] } : { ...hit, title_version: 'Live', isrc: 'INABC2519302' },
    async () => {
      expect(await deezerRecording({ title: hit.title, artist: hit.artist.name, duration: 192 })).toBeNull();
    },
  );
});

test('a different singer cannot inherit a code from a partial search hit', async () => {
  const hit = { id: 91612, title: 'Silver Rain', artist: { id: 8, name: 'Mira' }, duration: 192 };
  await withProvider(
    (url) =>
      url.includes('search/track')
        ? { data: [hit] }
        : { ...hit, contributors: [hit.artist, { id: 9, name: 'Jules' }], isrc: 'INABC2519304' },
    async () => {
      expect(await deezerRecording({ title: hit.title, artist: hit.artist.name, duration: 192 })).toBeNull();
      expect(await recordingCode('dz:91612', { title: hit.title, artist: 'Mira', duration: 192 })).toBeNull();
    },
  );
});

test('structured contributor names stay intact and album repeats keep their positions', async () => {
  const artist = { id: 12, name: 'Sand & Sea', role: 'Main' };
  const hit = {
    id: 91621,
    title: 'Seafoam',
    artist,
    contributors: [artist],
    duration: 192,
    album: { id: 91621, title: artist.name },
  };
  await withProvider(
    (url) =>
      url.includes('itunes')
        ? { results: [] }
        : url.includes('search/track')
          ? { data: [hit] }
          : url.endsWith('/album/91621')
            ? { ...hit.album, artist, tracks: { data: [hit, hit] } }
            : { data: [] },
    async () => {
      const result = await catalog('Seafoam', 'suggest');
      const first = result?.rows[0]?.track;
      expect(first.artists).toEqual([artist.name]);
      expect(first.artistIds).toEqual(['dz:12']);
      expect(first.recordingId).toBeTruthy();
      const album = await catalogAlbum('dz:91621');
      expect(album?.tracks.map((t) => t.recordingId)).toEqual([first.recordingId, first.recordingId]);
    },
  );
});
