import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RecordingStore, providerRef, resolveTracks, recordingDto } from '../server/recordings.ts';
import { artistCredits } from '../web/src/lib/credits.ts';

const a = {
  id: 'apple:513',
  source: 'apple',
  title: 'South',
  artists: ['Alice', 'Lark'],
  album: 'Alice',
  albumId: 'apple_al:513',
  thumb: 'https://img.test/a.jpg',
  trackNumber: 1,
  duration: 201,
};
const b = {
  ...a,
  source: 'deezer',
  id: 'dz:513',
  album: 'Singles',
  albumId: 'dz:513',
  thumb: 'https://img.test/b.jpg',
  trackNumber: 3,
  artists: ['Lark', 'Alice'],
  artistIds: ['dz:41', 'dz:42'],
  duration: 202,
};

test('local identity survives reordering, richer details, restart, split and rollback', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vyune-'));
  const path = join(dir, 'test.sqlite');
  let db = new RecordingStore(path);
  try {
    const [first] = db.resolve([{ ...a, duration: 0 }]);
    const [second] = db.resolve([b]);
    expect(second.recordingId).not.toBe(first.recordingId);
    const [x, y] = db.resolve([a, b]);
    expect(x.recordingId).toBe(first.recordingId);
    expect(y.recordingId).toBe(first.recordingId);
    expect(db.canonical(second.recordingId)).toBe(first.recordingId);
    expect(x.artistIds).toEqual(['dz:42', 'dz:41']);
    expect(x.thumb).toBe(a.thumb);
    expect(y.thumb).toBe(b.thumb);
    expect(x.releases.map((r) => r.track).sort()).toEqual([1, 3]);
    expect(x.status).toBe('verified');
    expect(x.revision).toBeGreaterThan(first.revision);
    db.close();
    db = new RecordingStore(path);
    const [z] = db.resolve([b, a]);
    expect(z.recordingId).toBe(first.recordingId);
    expect(z.revision).toBe(x.revision);
    expect(() =>
      db.transaction(() => {
        db.split(second.recordingId);
        expect(db.canonical(second.recordingId)).toBe(second.recordingId);
        throw new Error('cancel');
      }),
    ).toThrow('cancel');
    expect(db.canonical(second.recordingId)).toBe(first.recordingId);
    db.split(second.recordingId);
    db.close();
    db = new RecordingStore(path);
    const [restored, original] = db.resolve([b, a]);
    expect(restored.recordingId).toBe(second.recordingId);
    expect(original.recordingId).toBe(first.recordingId);
    expect(restored.status).toBe('conflict');
    expect(original.aliases).toHaveLength(1);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('aliases are typed, opaque and never derived from display data', () => {
  const db = new RecordingStore(':memory:');
  try {
    const [item] = db.resolve([a]);
    expect(item.recordingId).not.toContain(a.title);
    expect(db.lookup(providerRef('itunes', 'track', 'itunes:513')!)).toBe(item.recordingId);
    for (const kind of ['artist', 'album', 'video'] as const)
      expect(db.lookup(providerRef('apple', kind, '513')!)).toBeNull();
    expect(providerRef('apple', 'track', 'apple_al:513')).toBeNull();
    expect(providerRef('deezer', 'track', 'dz:undefined')).toBeNull();
    const yt = { ...a, source: 'yt', id: 'abcdef12345' };
    const [song, video] = db.resolve([yt, { ...yt, isVideo: true }]);
    expect(song.recordingId).not.toBe(video.recordingId);
    expect(video.aliases).toHaveLength(1);
    expect(db.resolve([{ ...a, id: '' }])[0].recordingId).toBeUndefined();
  } finally {
    db.close();
  }
});

test('a weak intermediate cannot bridge incompatible endpoints or overwrite changed metadata', () => {
  const db = new RecordingStore(':memory:');
  try {
    const A = { ...a, album: '', albumId: null, duration: 200 };
    const B = { ...A, id: 'apple:514', duration: 203 };
    const C = { ...A, id: 'apple:515', duration: 206 };
    const rows = db.resolve([B, C, A]);
    expect(rows[1].recordingId).not.toBe(rows[2].recordingId);
    const [changed] = db.resolve([{ ...A, title: 'Different' }]);
    expect(changed.status).toBe('conflict');
    expect(changed.aliases).toHaveLength(1);
    expect(db.resolve([A])[0].status).toBe('conflict');
    const [studio, live] = db.resolve([
      { ...a, id: 'apple:700', isrc: 'gb-abc-25-00001' },
      { ...b, id: 'dz:701', title: 'South (Live)', isrc: 'GBABC2500001' },
    ]);
    expect(studio.recordingId).not.toBe(live.recordingId);
    expect(studio.status).toBe('conflict');
    expect(live.status).toBe('conflict');
  } finally {
    db.close();
  }
});

test('DTO refresh preserves deliberate repeats, structured groups and self-titled credits without transport data', () => {
  const row = {
    ...a,
    id: 'apple:12345',
    artistCredits: [
      { name: 'Alice', id: 'itunes:7' },
      { name: 'A & B', id: null },
    ],
    streams: ['secret'],
    encrypted_media_url: 'secret',
    url: 'secret',
    thumb: 'https://img.test/art?token=secret',
  };
  const result = recordingDto({ tracks: [row, row] });
  expect(result.tracks).toHaveLength(2);
  expect(new Set(result.tracks.map((t) => t.recordingId)).size).toBe(1);
  expect(artistCredits(result.tracks[0]).map((c) => c.name)).toEqual(['Alice', 'A & B']);
  expect(JSON.stringify(result)).not.toContain('secret');
  const [r] = resolveTracks([row]);
  expect(r.recordingId).toBe(result.tracks[0].recordingId);
});

test('sparse watch cards never replace richer evidence or freeze a later credited artist', () => {
  const db = new RecordingStore(':memory:');
  try {
    const yt = { source: 'yt', id: 'abcdefghijk', title: 'Sol', artists: ['Lark - Topic'], duration: 0 };
    const rich = {
      ...yt,
      artists: ['Lark', 'Alice'],
      artistIds: ['UCl', 'UCa'],
      duration: 196,
      album: 'Evening',
      albumId: 'MPREbOne',
    };
    const [seed] = db.resolve([yt]);
    const [updated] = db.resolve([rich]);
    expect(updated.status).toBe('provisional');
    const [again] = db.resolve([yt]);
    expect(again).toMatchObject({
      recordingId: seed.recordingId,
      artists: rich.artists,
      duration: 196,
      album: 'Evening',
      revision: updated.revision,
      status: 'provisional',
    });
  } finally {
    db.close();
  }
});

test('a stale merged DTO loses inherited fields after a split and conflicting metadata cannot replace a sleeve', () => {
  const db = new RecordingStore(':memory:');
  try {
    const [original] = db.resolve([a]);
    const [provisional] = db.resolve([{ ...b, duration: 0 }]);
    const [combined] = db.resolve([a, { ...b, isrc: 'GBABC2500003' }]);
    expect(combined.isrc).toBe('GBABC2500003');
    db.split(provisional.recordingId);
    const [again] = db.resolve([combined]);
    expect(again.recordingId).toBe(original.recordingId);
    expect(again.isrc).toBeNull();
    expect(again.artistIds).toEqual([null, null]);
    const [wrong] = db.resolve([
      { ...a, title: 'Changed', album: 'Wrong', albumId: 'apple_al:99', thumb: b.thumb },
    ]);
    expect(wrong).toMatchObject({
      title: a.title,
      album: a.album,
      albumId: a.albumId,
      thumb: a.thumb,
      status: 'conflict',
    });
  } finally {
    db.close();
  }
});

test('a missing cover can use the same release only, and a container with empty artists retains tracks', () => {
  const db = new RecordingStore(':memory:');
  try {
    const [original, , other] = db.resolve([
      { ...a, thumb: undefined },
      { ...a, id: 'apple:514' },
      { ...b, thumb: undefined },
    ]);
    expect(original.thumb).toBe(a.thumb);
    expect(other.thumb).toBeNull();
    expect(original.releases).toHaveLength(2);
    const page = recordingDto(
      { id: 'apple_al:88', source: 'apple', artists: [], tracks: [{ ...a, streams: ['private'] }] },
      true,
    );
    expect(page.tracks).toHaveLength(1);
    expect(JSON.stringify(page)).not.toContain('private');
  } finally {
    db.close();
  }
});
