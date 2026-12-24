import { expect, test } from 'bun:test';
import { identify, selectBestIdentityCandidate as choose } from '../server/identify.ts';

const query = { title: 'Rain', artist: 'Alice', duration: 200 };
const studio = { ...query, source: 'itunes', album: 'Clouds', isrc: 'INABC2500001' };
const alternate = { ...studio, source: 'deezer', isrc: 'INABC2500002' };

test('duplicate provider hits never transfer a live code onto the studio winner', () => {
  const live = { ...alternate, album: 'Live at Wembley' };
  for (const rows of [
    [studio, live, live],
    [live, studio, live],
    [live, live, studio],
  ]) {
    const result = choose(query, rows);
    expect(result?.canonical.album).toBe('Clouds');
    expect(result?.isrc).toBe(studio.isrc);
    expect(result?.sources).toEqual(['itunes']);
  }
  expect(choose(query, [studio, { ...live, isrc: studio.isrc }])?.isrc).toBeNull();
});

test('conflicting codes require independent agreement and case/separator normalization', () => {
  const repeated = { ...alternate, source: 'dz' };
  expect(choose(query, [alternate, repeated, studio])).toBeNull();
  const second = { ...alternate, source: 'lrcred', isrc: 'in-abc-25-00002' };
  const result = choose(query, [alternate, repeated, studio, second]);
  expect(result?.isrc).toBe(alternate.isrc);
  expect(result?.sources).toEqual(['deezer', 'lrcred']);
  expect(choose(query, [second, repeated, studio, alternate])).toEqual(result);
  expect(choose(query, [{ ...studio, isrc: 'INVALID' }])?.isrc).toBeNull();
  expect(choose({ ...query, isrc: studio.isrc }, [alternate, second])).toBeNull();
});

test('missing evidence cannot bridge mutually incompatible edits or performers', () => {
  const unknown = { ...query, source: 'itunes' };
  const clean = { ...unknown, source: 'lrcred', isExplicit: false };
  const explicit = { ...unknown, source: 'deezer', isExplicit: true };
  expect(choose(query, [unknown, clean, explicit])).toBeNull();
  expect(choose(query, [{ ...studio, artist: 'Bob', album: 'Alice' }])).toBeNull();
  expect(
    choose({ ...query, source: 'itunes', artistIds: ['itunes:1'] }, [{ ...studio, artistIds: ['itunes:2'] }]),
  ).toBeNull();
  expect(
    choose({ ...query, title: 'Rain (Live at Wembley)' }, [{ ...studio, title: 'Rain (Live at Glastonbury)' }]),
  ).toBeNull();
  expect(choose(query, [{ ...studio, artist: 'Bob, Alice' }])).toBeNull();
  expect(choose({ ...query, artist: 'T-Series' }, [studio, { ...alternate, artist: 'Bob' }])).toBeNull();
  expect(choose(query, [{ ...studio, duration: 0 }])).toBeNull();
  expect(choose({ ...query, album: 'Clouds' }, [{ ...studio, duration: 0 }])?.isrc).toBe(studio.isrc);
});

test('identity cache keys preserve editions, revisions and exact runtimes, and use full provider titles', async () => {
  const saved = globalThis.fetch;
  let requests = 0;
  let title = 'Rain';
  globalThis.fetch = (async (input) => {
    requests++;
    if (!String(input).includes('api.deezer.com')) return Response.json({});
    return Response.json({
      data: [
        { id: 999, title_short: 'Rain', title, artist: { name: 'Alice' }, duration: '3:20', isrc: alternate.isrc },
      ],
    });
  }) as typeof fetch;
  try {
    const q = { ...query, recordingId: 'rain-cache', revision: 1 };
    const first = await identify(q);
    expect(first?.canonical.title).toBe('Rain');
    const initial = requests;
    expect(await identify(q)).toEqual(first);
    expect(requests).toBe(initial);
    title = 'Rain (Live)';
    const live = { ...q, title };
    expect((await identify(live))?.canonical.title).toBe(title);
    expect(requests).toBeGreaterThan(initial);
    expect(await identify({ ...q, revision: 2 })).toBeNull();
    expect(await identify({ ...q, duration: 200.3 })).toBeNull();
    expect(await identify({ ...q, edition: 'Live' })).toBeTruthy();
  } finally {
    globalThis.fetch = saved;
  }
});

test('provider metadata cache keys distinguish raw versions, precise clocks and merge revisions', async () => {
  const { contextFrom, songKey } = await import('../server/lyrics/engine.ts');
  const base = { title: 'South', artist: 'Violet', duration: 202, recordingId: 'rec_1', revision: 1 };
  for (const delta of [
    { title: 'South (Live)' },
    { edition: 'Live' },
    { duration: 202.2 },
    { revision: 2 },
    { explicit: false },
  ]) {
    const changed = { ...base, ...delta };
    expect(songKey(changed)).not.toBe(songKey(base));
    expect(songKey(contextFrom(changed))).not.toBe(songKey(contextFrom(base)));
  }
});
