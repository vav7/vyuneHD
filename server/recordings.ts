import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeIsrc, recordingCompatibility, recordingTitleKey, type RecordingEvidence } from './match.ts';
import { normKey, normalizeTrack } from './normalize.ts';
import type { Ref, Provider, Credit, Release, RecordingMetadata } from './recording-types.ts';

export type { RecordingMetadata } from './recording-types.ts';
const providers = new Map<string, Provider>([
  ['apple', 'itunes'],
  ['apple_al', 'itunes'],
  ['itunes', 'itunes'],
  ['dz', 'deezer'],
  ['deezer', 'deezer'],
  ['yt', 'yt'],
  ['saavn', 'saavn'],
]);
export function providerRef(source: string, kind: Ref['kind'], raw: unknown): Ref | null {
  const value = String(raw ?? '').trim();
  const prefix = /^([^:]+):/.exec(value)?.[1];
  const provider = providers.get(prefix || source);
  const id = prefix ? value.slice(prefix.length + 1) : value;
  if (prefix && source && kind !== 'artist' && providers.get(source) !== provider) return null;
  if (!provider || !/^[\w.-]{1,160}$/.test(id) || /^(?:null|undefined|0)$/.test(id)) return null;
  if (prefix === 'apple_al' && kind !== 'album') return null;
  if ((provider === 'itunes' || provider === 'deezer') && !/^\d+$/.test(id)) return null;
  return { provider, kind, id };
}
const refKey = (r: Ref) => [r.provider, r.kind, r.id].join(':');
function cover(url: unknown) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  try {
    const u = new URL(url);
    if (
      u.username ||
      u.password ||
      /(?:^|\.)googlevideo\.com$/i.test(u.hostname) ||
      /\.(mp4|webm|m4a|mp3)$/i.test(u.pathname)
    )
      return null;
    for (const key of u.searchParams.keys()) if (/auth|token|expir|sig|credential|key/i.test(key)) return null;
    return url;
  } catch {
    return null;
  }
}

interface Evidence extends RecordingEvidence {
  artists: string[];
  artistCredits: { name: string; id: string | null; roles?: string[] }[];
  ref: Ref | null;
  release?: Release;
  isolated: boolean;
}
type Row = Record<string, any>;
function evidence(t: Row): Evidence {
  const n = normalizeTrack(t);
  const video = !!(t.isVideo || t.isLive || (t.mvVideoId === t.id && t.id));
  const ref = providerRef(t.source, video ? 'video' : 'track', t.id);
  const album = providerRef(t.source, 'album', n.albumId);
  const position = (x: unknown) => (Number.isInteger(x) && Number(x) > 0 ? Number(x) : undefined);
  return {
    ref,
    source: ref?.provider,
    title: n.title,
    artists: n.artists,
    artistCredits: n.artistCredits,
    durationSec: n.durationSec || undefined,
    album: n.album?.title,
    explicit: n.explicit,
    isrc: normalizeIsrc(n.isrc) || undefined,
    language: t.language || undefined,
    edition: t.edition || undefined,
    subtitle: t.subtitle || undefined,
    isolated: video || !!t.isUpload,
    isVideo: video,
    release: album
      ? {
          ref: album,
          title: n.album.title,
          cover: cover(t.thumb),
          track: position(t.trackNumber),
          disc: position(t.discNumber),
        }
      : undefined,
  };
}

// Details can add credits or runtime. Never feed a field inherited from a
// different provider back into the evidence for this provider.
function extend(old: Evidence, next: Evidence): Evidence | null {
  // oEmbed supplies a channel byline, not a list of performers.
  const sparse = (r: Evidence) =>
    r.source === 'yt' && !r.durationSec && !r.album && !r.artistCredits.some((c) => c.id);
  if (sparse(next) && !sparse(old)) return old;
  if (sparse(old) && !sparse(next)) return next;
  const prior = new Map(old.artistCredits.map((c) => [normKey(c.name), c]));
  const credits = next.artistCredits.map((c) => {
    const before = prior.get(normKey(c.name));
    return {
      name: c.name,
      id: c.id || before?.id || null,
      roles: c.roles?.length ? c.roles : (before?.roles ?? c.roles),
    };
  });
  const contains = (a: Evidence, b: Evidence) =>
    b.artists.every((n) => a.artists.some((m) => normKey(n) === normKey(m)));
  if (!contains(old, next) && !contains(next, old)) return null;
  if (credits.some((c) => c.id && prior.get(normKey(c.name))?.id && prior.get(normKey(c.name)).id !== c.id))
    return null;
  const merged = { ...old };
  for (const [k, v] of Object.entries(next)) if (v != null && v !== '') merged[k] = v;
  merged.artistCredits = contains(next, old) ? credits : old.artistCredits;
  merged.artists = merged.artistCredits.map((c) => c.name);
  if (old.release && next.release) {
    if (refKey(old.release.ref) !== refKey(next.release.ref)) return null;
    merged.release = {
      ...next.release,
      cover: next.release.cover || old.release.cover,
      track: next.release.track ?? old.release.track,
      disc: next.release.disc ?? old.release.disc,
    };
  }
  const common = {
    isVideo: false,
    artistCredits: merged.artistCredits,
    artists: merged.artists,
    durationSec: merged.durationSec,
    explicit: merged.explicit,
    album: merged.album,
  };
  const check = recordingCompatibility(
    {
      ...old,
      ...common,
      durationSec: old.durationSec || common.durationSec,
      explicit: old.explicit ?? merged.explicit,
      album: old.album || merged.album,
    },
    { ...merged, isVideo: false, durationSec: common.durationSec },
  );
  if (!check.ok && !['missing-runtime', 'uncertain-edit'].includes(check.reason)) return null;
  return merged;
}

type Member = { id: string; root: string; revision: number; frozen: number; reason: string; evidence: Evidence };
type Options = { dedupe?: boolean; preferFirst?: boolean };
const schema = `
  PRAGMA busy_timeout=4000;
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS recordings(
    id TEXT PRIMARY KEY, root TEXT NOT NULL REFERENCES recordings(id), revision INTEGER NOT NULL DEFAULT 1,
    frozen INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT 'provider-ref'
  );
  CREATE INDEX IF NOT EXISTS recording_root ON recordings(root);
  CREATE TABLE IF NOT EXISTS aliases(
    provider TEXT, kind TEXT, external TEXT, owner TEXT UNIQUE NOT NULL REFERENCES recordings(id),
    title_key TEXT NOT NULL, code TEXT, evidence TEXT NOT NULL, PRIMARY KEY(provider,kind,external)
  );
  CREATE INDEX IF NOT EXISTS by_title ON aliases(title_key);
  CREATE INDEX IF NOT EXISTS by_code ON aliases(code);
  CREATE TABLE IF NOT EXISTS observations(
    owner TEXT REFERENCES recordings(id), reason TEXT, evidence TEXT, PRIMARY KEY(owner,reason,evidence)
  );
`;

// Each immutable alias owner starts as its own recording. root is a one-hop
// redirect, always to the oldest surviving owner. No provider data is deleted.
export class RecordingStore {
  private db: DatabaseSync;
  private statements = new Map<string, StatementSync>();
  private depth = 0;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(schema);
  }
  close() {
    this.db.close();
  }
  private sql(text: string) {
    if (!this.statements.has(text)) this.statements.set(text, this.db.prepare(text));
    return this.statements.get(text)!;
  }
  transaction<T>(fn: () => T): T {
    const n = this.depth;
    this.db.exec(n ? 'SAVEPOINT s' + n : 'BEGIN IMMEDIATE');
    this.depth++;
    try {
      const result = fn();
      if (result instanceof Promise) throw new Error('Recording transactions must be synchronous');
      this.db.exec(n ? 'RELEASE s' + n : 'COMMIT');
      return result;
    } catch (error) {
      this.db.exec(n ? 'ROLLBACK TO s' + n + '; RELEASE s' + n : 'ROLLBACK');
      throw error;
    } finally {
      this.depth--;
    }
  }
  canonical(id: string): string | null {
    return (this.sql('SELECT root FROM recordings WHERE id=?').get(id)?.root as string) ?? null;
  }
  private owner(ref: Ref): string | null {
    return (
      (this.sql('SELECT owner FROM aliases WHERE provider=? AND kind=? AND external=?').get(
        ref.provider,
        ref.kind,
        ref.id,
      )?.owner as string) ?? null
    );
  }
  lookup(ref: Ref) {
    const id = this.owner(ref);
    return id && this.canonical(id);
  }
  private members(root: string): Member[] {
    return this.sql(
      'SELECT r.*,a.evidence FROM recordings r JOIN aliases a ON a.owner=r.id WHERE root=? ORDER BY r.rowid',
    )
      .all(root)
      .map((r) => ({ ...r, evidence: JSON.parse(String(r.evidence)) }) as Member);
  }
  private bump(root: string) {
    this.sql('UPDATE recordings SET revision=revision+1 WHERE id=?').run(root);
  }
  split(reference: string | Ref, reason = 'manual-split') {
    this.transaction(() => {
      const id = typeof reference === 'string' ? reference : this.owner(reference);
      if (!id) throw new Error('Unknown reference');
      const root = this.canonical(id);
      if (!root) throw new Error('Unknown recording');
      const rest = this.members(root).filter((m) => m.id !== id);
      const survivor = rest[0]?.id;
      if (survivor) {
        this.sql('UPDATE recordings SET root=? WHERE root=? AND id<>?').run(survivor, root, id);
        this.bump(survivor);
      }
      this.sql('UPDATE recordings SET root=id, frozen=1, reason=?, revision=revision+1 WHERE id=?').run(
        reason,
        id,
      );
    });
  }
  private register(e: Evidence, cached: boolean, changed: Set<string>) {
    const ref = e.ref!;
    let id = this.owner(ref);
    if (id && cached) return id;
    const json = JSON.stringify(e);
    if (!id) {
      id = 'rec_' + crypto.randomUUID();
      this.sql('INSERT INTO recordings(id,root) VALUES (?,?)').run(id, id);
      this.sql('INSERT INTO aliases VALUES (?,?,?,?,?,?,?)').run(
        ref.provider,
        ref.kind,
        ref.id,
        id,
        recordingTitleKey(e),
        e.isrc || null,
        json,
      );
    } else {
      const old = this.sql(
        'SELECT evidence,frozen,root FROM aliases JOIN recordings ON id=owner WHERE owner=?',
      ).get(id);
      if (old.evidence === json || old.frozen) return id;
      const enriched = extend(JSON.parse(String(old.evidence)), e);
      const updated = JSON.stringify(enriched);
      if (updated === old.evidence) return id;
      if (!enriched) {
        this.sql("INSERT OR IGNORE INTO observations VALUES (?,'contradiction',?)").run(id, json);
        this.split(id, 'contradiction');
        return id;
      }
      this.sql('UPDATE aliases SET evidence=?, title_key=?, code=? WHERE owner=?').run(
        updated,
        recordingTitleKey(enriched),
        enriched.isrc || null,
        id,
      );
      const root = String(old.root);
      this.bump(root);
      if (this.members(root).some((m) => m.id !== id && !recordingCompatibility(m.evidence, enriched).ok))
        this.split(id, 'group-conflict');
    }
    changed.add(id);
    this.sql("INSERT OR IGNORE INTO observations VALUES (?,'source',?)").run(id, json);
    return id;
  }

  private link(id: string) {
    const root = this.canonical(id)!;
    const members = this.members(root);
    const current = members.find((m) => m.id === id)!;
    const e = current.evidence;
    if (current.frozen || e.isolated || !e.artists.length) return;
    const candidates = this.sql(
      `SELECT DISTINCT r.root FROM aliases a JOIN recordings r ON r.id=a.owner
      WHERE (a.title_key=? OR a.code=?) AND r.root<>? ORDER BY r.root`,
    ).all(recordingTitleKey(e), e.isrc || null, root);
    const peers: Member[][] = [];
    for (const candidate of candidates) {
      const group = this.members(String(candidate.root));
      if (group.some((m) => m.evidence.isolated)) continue;
      const contradictory = group.filter(
        (m) => e.isrc && m.evidence.isrc === e.isrc && !recordingCompatibility(m.evidence, e).ok,
      );
      if (contradictory.length) {
        for (const other of contradictory) if (!other.frozen) this.split(other.id, 'code-conflict');
        this.split(id, 'code-conflict');
        return;
      }
      if (
        !group.some((m) => m.frozen) &&
        members.every((m) => group.every((n) => recordingCompatibility(m.evidence, n.evidence).ok))
      )
        peers.push(group);
    }
    if (!peers.length) return;
    // Ambiguous bridge: never choose a side by input order.
    if (
      peers.some((g, i) =>
        peers
          .slice(i + 1)
          .some((h) => g.some((m) => h.some((n) => !recordingCompatibility(m.evidence, n.evidence).ok))),
      )
    )
      return;
    const groups = [members, ...peers];
    const oldest = groups.map((g) => g[0]).sort((a, b) => this.order(a.id) - this.order(b.id))[0];
    for (const [other] of groups) {
      if (other.id === oldest.id) continue;
      const reason = recordingCompatibility(oldest.evidence, other.evidence).reason;
      this.sql('UPDATE recordings SET root=?,reason=? WHERE root=?').run(oldest.id, reason, other.id);
    }
    this.bump(oldest.id);
  }
  private order(id: string) {
    return Number(this.sql('SELECT rowid AS n FROM recordings WHERE id=?').get(id).n);
  }

  resolve<T>(tracks: T[], options: Options = {}): Array<T & RecordingMetadata> {
    if (!tracks.length) return [];
    const inputs = tracks.map((track, i) => ({ i, track, e: evidence(track as Row) }));
    const ids = new Map<number, string>();
    return this.transaction(() => {
      const byRef = inputs
        .filter((x) => x.e.ref && x.e.title)
        .sort((a, b) => refKey(a.e.ref).localeCompare(refKey(b.e.ref)));
      const changed = new Set<string>();
      for (const { i, track, e } of byRef) ids.set(i, this.register(e, !!(track as Row).recordingId, changed));
      for (const id of changed) this.link(id);
      const result = inputs.map(({ i, track }) => {
        const id = ids.get(i);
        if (!id) return track as T & RecordingMetadata;
        const root = this.canonical(id);
        return present(track, id, this.members(root));
      });
      if (!options.dedupe) return result;
      const groups: number[][] = [];
      const seen = new Map<string, number[]>();
      for (const [i, t] of result.entries()) {
        const id = t.recordingId;
        // Rows without reliable references can only be grouped for display.
        const match = id
          ? seen.get(id)
          : groups.find((g) =>
              g.every((j) => !result[j].recordingId && recordingCompatibility(inputs[i].e, inputs[j].e).ok),
            );
        if (match) match.push(i);
        else {
          const group = [i];
          groups.push(group);
          if (id) seen.set(id, group);
        }
      }
      return groups.map((g) => {
        if (!options.preferFirst && result[g[0]].recordingId)
          g.sort((a, b) => refKey(inputs[a].e.ref).localeCompare(refKey(inputs[b].e.ref)));
        return result[g[0]];
      });
    });
  }
}

function present<T>(track: T, owner: string, group: Member[]): T & RecordingMetadata {
  const own = group.find((m) => m.id === owner)!;
  const base = own.evidence;
  const aliases = group.map((m) => m.evidence.ref);
  const releases = new Map<string, Release>();
  const people = new Map<string, Credit>();
  for (const { evidence: e } of [own, ...group.filter((m) => m !== own)]) {
    if (e.release) {
      const key = refKey(e.release.ref);
      const previous = releases.get(key);
      if (!previous) releases.set(key, e.release);
      else if (!previous.cover && e.release.cover) releases.set(key, { ...previous, cover: e.release.cover });
    }
    for (const c of e.artistCredits) {
      const key = normKey(c.name);
      const credit: Credit = people.get(key) || { name: c.name, roles: [], refs: [] };
      credit.roles = [...new Set([...credit.roles, ...(c.roles || [])])];
      const r = providerRef(e.source, 'artist', c.id);
      if (r && !credit.refs.some((other) => refKey(other) === refKey(r))) credit.refs.push(r);
      people.set(key, credit);
    }
  }
  const t = track as Row;
  const credits = [...people.values()];
  const artistCredits = base.artistCredits.map((c) => {
    const related = people.get(normKey(c.name)).refs[0];
    const legacy =
      related && { deezer: 'dz:', itunes: 'itunes:', yt: '', saavn: '' }[related.provider] + related.id;
    return { ...c, id: c.id || legacy || null };
  });
  const apple =
    base.ref.provider === 'itunes' ? base.ref : aliases.find((r) => r.provider === 'itunes' && r.kind === 'track');
  const release = base.release && releases.get(refKey(base.release.ref));
  const albumId = release
    ? { itunes: 'apple_al:', deezer: 'dz:', yt: '', saavn: '' }[release.ref.provider] + release.ref.id
    : t.albumId;
  const album =
    base.album && typeof t.album === 'object' && t.album
      ? { title: base.album, id: albumId }
      : base.album || t.album;
  const isrc = group.find((m) => m.evidence.isrc)?.evidence.isrc;
  const status: RecordingMetadata['status'] = own.frozen
    ? 'conflict'
    : group.length > 1
      ? 'verified'
      : 'provisional';
  return {
    ...track,
    recordingId: group[0].id,
    revision: group[0].revision,
    status,
    credits,
    aliases,
    provenance: group.map((m) => ({ ref: m.evidence.ref, reason: m.reason })),
    release: release?.ref,
    releases: [...releases.values()],
    title: base.title,
    album,
    albumId,
    language: base.language,
    subtitle: base.subtitle,
    edition: base.edition,
    artists: base.artists,
    artistCredits,
    artistIds: artistCredits.map((c) => c.id),
    thumb: release?.cover || cover(t.thumb),
    trackNumber: release?.track ?? t.trackNumber,
    discNumber: release?.disc ?? t.discNumber,
    appleMusicId: apple?.id || null,
    duration: base.durationSec || t.duration || 0,
    durationSec: base.durationSec || 0,
    explicit: base.explicit,
    isrc: own.frozen ? null : isrc || null,
  };
}

let singleton: RecordingStore;
export function recordingStore() {
  const testing = process.env.NODE_ENV === 'test' || process.argv.some((s) => /[/\\]tests[/\\]/.test(s));
  const path =
    process.env.VYUNE_RECORDING_DB ||
    (testing ? ':memory:' : fileURLToPath(new URL('../data/recordings.sqlite', import.meta.url)));
  return (singleton ??= new RecordingStore(path));
}
export function resolveTracks<T>(tracks: T[], options?: Options) {
  const resolved = recordingStore().resolve(tracks, options);
  return resolved.map((row,i) => {
    const original = tracks[i] as Row;
    if(original?.source !== 'yt') return row;
    return {...row, ...original, recordingId:row.recordingId, revision:row.revision,
      id:original.id, source:'yt', artistIds:original.artistIds, albumId:original.albumId};
  });
}

// Only metadata crosses this boundary. The same projection is applied to
// persisted content caches, before a response can become a source of evidence.
const fields = new Set(
  (
    'id source title subtitle edition artists artistCredits artistIds album albumId thumb ' +
    'duration durationSec explicit isrc appleMusicId spotifyId genre year releaseYear language channel trackNumber ' +
    'discNumber playCount isVideo isLive mvVideoId officialVideoId isUpload playlistItem fromPlaylist lyricMatch ' +
    'recordingId status revision release releases aliases provenance credits rank musicVideoType'
  ).split(' '),
);
export function recordingDto(value: any, snapshot = false) {
  const tracks: Row[] = [];
  function project(v: any): any {
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(project);
    if (
      v.source &&
      v.id &&
      Array.isArray(v.artists) &&
      v.artists.every((a) => typeof a === 'string') &&
      v.kind !== 'album' &&
      !Array.isArray(v.tracks)
    ) {
      const n = normalizeTrack(v);
      const track = Object.fromEntries(Object.entries(n).filter(([k]) => fields.has(k)));
      track.thumb = cover(track.thumb);
      tracks.push(track);
      return track;
    }
    return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, project(item)]));
  }
  const result = project(value);
  if (tracks.length && !snapshot) resolveTracks(tracks).forEach((r, i) => Object.assign(tracks[i], r));
  return result;
}
