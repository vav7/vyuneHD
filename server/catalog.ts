import { searchProvider } from './catalog-provider.ts';
import { rankCatalog } from './search-quality.ts';
import { parseSearchIntent } from './search-intent.ts';
import { AsyncResolver, TTLCache, safeFetch, withTimeout } from './cache.ts';
import {
  normalizeIsrc, rankEligibleRecordings, recordingCompatibility,
  type RecordingEvidence,
} from './match.ts';
import { normKey, normalizeTrack, parseDuration, parseExplicit, splitArtists, stripTags } from './normalize.ts';
import { resolveTracks } from './recordings.ts';

const cache = new AsyncResolver(new TTLCache({ max: 350 }), { ttl: 600000 });
async function request(path) {
  return cache
    .resolve(path, async () => {
      const response = await safeFetch(path, { signal: AbortSignal.timeout(2000) });
      return response?.ok ? response.json() : null;
    })
    .catch(() => null);
}
const dz = (path) => request('https://api.deezer.com/' + path);
const appleRaw = (query) =>
  request('https://itunes.apple.com/' + query + '&country=IN&media=music');
const apple = async (query) => (await appleRaw(query))?.results || [];
const art = (t) => typeof t.artworkUrl100 === 'string'
  ? t.artworkUrl100.replace('100x100bb', '1000x1000bb') : undefined;
const unwanted = /\b(?:slowed|reverb|mashup|karaoke|nightcore|fan[ -]?(?:made|upload|edit)|sped[ -]up|8d|reaction|shorts|bootleg|cover version|status video|tribute to)\b/i;
export const clean = (title) => Boolean(title && String(title).trim()) && !unwanted.test(title);
const label = (value: unknown) => typeof value === 'string' ? stripTags(value).normalize('NFC') : '';
const numericId = (value: unknown) => /^[1-9]\d*$/.test(String(value)) ? String(value) : null;

type CatalogCredit = { name: string; id: string | null; roles: string[] };

function deezerCredits(t): CatalogCredit[] {
  const contributors = Array.isArray(t.contributors) ? t.contributors.filter(c => label(c?.name)) : [];
  if (label(t.artist?.name) && !contributors.some(c =>
    t.artist.id && c.id ? String(c.id) === String(t.artist.id) : normKey(c.name) === normKey(t.artist.name)
  )) contributors.unshift(t.artist);
  return contributors.map(c => ({
    name: label(c.name),
    id: numericId(c.id) ? 'dz:' + c.id : null,
    roles: label(c.role) ? [label(c.role)] : [],
  }));
}

// Keep full titles, structured bylines and release coordinates together. No transport fields.
export function catalogCandidate(t) {
  if (t?.trackId || t?.trackName || t?.wrapperType === 'track') {
    const artists = splitArtists(label(t.artistName));
    const artistCredits: CatalogCredit[] = artists.map((name, i) => ({
      name, id: i === 0 && numericId(t.artistId) ? 'itunes:' + t.artistId : null, roles: [],
    }));
    return {
      id: numericId(t.trackId) ? 'apple:' + t.trackId : null,
      appleMusicId: numericId(t.trackId),
      source: 'apple' as const,
      title: label(t.trackName),
      artists,
      artistCredits,
      artistIds: artistCredits.map(c => c.id),
      album: label(t.collectionName),
      albumId: numericId(t.collectionId) ? 'apple_al:' + t.collectionId : null,
      duration: parseDuration(t.trackTimeMillis) / 1000,
      thumb: art(t),
      explicit: parseExplicit(t.trackExplicitness),
      isrc: normalizeIsrc(t.isrc10) || normalizeIsrc(t.isrc),
      trackNumber: t.trackNumber,
      discNumber: t.discNumber,
      genre: t.primaryGenreName,
      year: Number(label(t.releaseDate).slice(0, 4)) || undefined,
    };
  }
  const artistCredits = deezerCredits(t || {});
  return {
    id: numericId(t?.id) ? 'dz:' + t.id : null,
    source: 'deezer' as const,
    title: label(t?.title),
    edition: label(t?.title_version) || undefined,
    artistCredits,
    artists: artistCredits.map(c => c.name),
    artistIds: artistCredits.map(c => c.id),
    album: label(t?.album?.title),
    albumId: numericId(t?.album?.id) ? 'dz:' + t.album.id : null,
    thumb: t?.album?.cover_xl || t?.cover,
    duration: parseDuration(t?.duration),
    rank: t?.rank,
    explicit: parseExplicit(t?.explicit_lyrics),
    isrc: normalizeIsrc(t?.isrc),
    trackNumber: t?.track_position,
    discNumber: t?.disk_number,
  };
}

function tracksOf(rows) {
  return (Array.isArray(rows) ? rows : []).map(catalogCandidate)
    .filter(t => t.id && t.title && t.artists.length);
}

function release(a) {
  return a.collectionId
    ? {
        id: 'apple_al:' + a.collectionId,
        kind: 'album',
        title: a.collectionName,
        subtitle: a.artistName,
        year: Number(a.releaseDate?.slice(0, 4)),
        thumb: art(a),
        type: a.trackCount <= 3 ? 'Single' : 'Album',
        genre: a.primaryGenreName,
      }
    : {
        id: 'dz:' + a.id,
        kind: 'album',
        title: a.title,
        subtitle: a.artist?.name,
        thumb: a.cover_xl,
        year: Number(a.release_date?.slice(0, 4)),
        type: a.record_type === 'single' ? 'Single' : 'Album',
      };
}
export function mergeCatalog(list: any[]) {
  const allowed = list.filter(t => clean(t?.title) && t.artists?.[0] && !t.artists.some(a => unwanted.test(a)));
  return resolveTracks(allowed, { dedupe: true });
}

function searchArtist(raw: any, apple: boolean) {
  const id = numericId(apple ? raw.artistId : raw.id);
  const title = label(apple ? raw.artistName : raw.name);
  if (!id || !title) return null;
  return {
    id: (apple ? 'itunes:' : 'dz:') + id, kind: 'artist', title,
    fans: Number(raw.nb_fan) || 0, thumb: label(raw.picture_xl) || undefined,
  };
}

function searchAlbum(raw: any, apple: boolean) {
  if (!numericId(apple ? raw.collectionId : raw.id)) return null;
  const album = release(raw);
  const artist = numericId(apple ? raw.artistId : raw.artist?.id);
  if (!label(album.title) || !label(album.subtitle)) return null;
  return {
    ...album, title: label(album.title), subtitle: label(album.subtitle),
    artistId: artist ? (apple ? 'itunes:' : 'dz:') + artist : null,
    thumb: label(album.thumb) || undefined,
  };
}

function searchTrack(raw: any) {
  const t = catalogCandidate(raw);
  if (!t.id || !t.title || !t.artists.length) return null;
  return { ...t, thumb: label(t.thumb) || undefined, rank: Number(raw.rank) || 0 };
}

function searchApple(raw: any) {
  if (raw.wrapperType === 'artist') return searchArtist(raw, true);
  if (raw.wrapperType === 'collection') return searchAlbum(raw, true);
  return raw.trackId && (!raw.kind || raw.kind === 'song') ? searchTrack(raw) : null;
}

const searchDz = (path: string, adapt: (row: any) => unknown) =>
  searchProvider('https://api.deezer.com/' + path, 'data', adapt);

const lyricHints = new AsyncResolver(new TTLCache({ max: 150 }), { ttl: 120_000, negativeTtl: 8_000 });

export async function catalog(query: string, filter = 'all') {
  const { term } = parseSearchIntent(query);
  const q = encodeURIComponent(term);
  const suffix = '?q=' + q + '&limit=50';
  const requests = [
    searchDz('search/artist' + suffix, row => searchArtist(row, false)),
    searchDz('search/track' + suffix, searchTrack),
    searchDz('search/album' + suffix, row => searchAlbum(row, false)),
    searchProvider('https://itunes.apple.com/search?term=' + q +
      '&entity=musicArtist,song,album&limit=75&country=IN&media=music', 'results', searchApple),
  ];
  const hint = normKey(term).split(' ').length >= 3
    ? lyricHints.resolve(term, () => withTimeout(lyricMatch(term).catch(() => null), 1100, null))
    : Promise.resolve(null);
  // Allow a slow first answer on cold connections. Once songs arrive, give
  // siblings a short grace period. Late results still fill the provider cache.
  const providers = requests.map(() => ({rows: [] as any[], failed: true, stale: false}));
  let ready: () => void;
  const usable = new Promise<void>(resolve => { ready = resolve; });
  const settled = Promise.all(requests.map(async (request, i) => {
    const result = await request;
    providers[i] = result;
    if (result.rows.some(row => !row.kind)) ready();
  }));
  await Promise.race([settled, usable]);
  await withTimeout(settled, 400);
  const snapshot = providers.slice();
  const [artists, songs, albums, apple] = snapshot;
  const lyric = await withTimeout(hint, 100);
  if (snapshot.every(p => p.failed)) return null;
  const tracks = [...songs.rows, ...apple.rows.filter(t => !t.kind)];
  const exact = artists.rows.filter(a => normKey(a.title) === normKey(term));
  if (exact.length === 1) {
    const id = exact[0].id;
    const top = await withTimeout(searchDz('artist/' + id.slice(3) + '/top?limit=12', searchTrack), 700, null);
    snapshot.push(top || { rows: [], failed: true, stale: false });
    if (top) tracks.push(...top.rows.filter(t => t.artistIds.includes(id)));
  }
  if (lyric) {
    const existing = tracks.findIndex(t => t.id === lyric.id);
    if (existing < 0) tracks.push(lyric);
    else {
      const native = tracks[existing];
      tracks[existing] = native.artists.length >= lyric.artists.length
        ? { ...native, lyricMatch: lyric.lyricMatch } : lyric;
    }
  }
  const ranked = rankCatalog(query, tracks,
    [...artists.rows, ...apple.rows.filter(a => a.kind === 'artist')],
    [...albums.rows, ...apple.rows.filter(a => a.kind === 'album')]);
  const rows = ranked.filter(row => filter === 'all' || filter === 'suggest' ||
    (row.track ? filter === 'songs' || filter === 'studio' : row.item.kind + 's' === filter));
  return {
    rows, continuation: null, partial: snapshot.some(p => p.failed || p.stale),
    stale: snapshot.some(p => p.stale),
  };
}
export async function catalogArtist(id) {
  const [source, n] = id.split(':');
  if (!/^\d+$/.test(n)) return null;
  if (source === 'itunes') {
    const [[artist,...albums],songs]=await Promise.all([apple('lookup?id='+n+'&entity=album&limit=40'),apple('lookup?id='+n+'&entity=song&limit=15')]);
    if (!artist) return null;

    return {
      id,
      name: artist.artistName,
      genre: artist.primaryGenreName,
      discography: albums.map(release),
      topSongs: mergeCatalog(tracksOf(songs.filter(t => t.trackId))),
    };
  }
  const [a, songs, albums, similar] = await Promise.all(
    ['', '/top?limit=20', '/albums?limit=60', '/related'].map((path) => dz('artist/' + n + path)),
  );
  if (!a?.name) return null;
  return {
    id,
    name: a.name,
    thumb: a.picture_xl,
    portrait: true,
    topSongs: mergeCatalog(tracksOf(songs?.data)),
    discography: (albums?.data || []).map(release),
    similar: (similar?.data || []).map((a) => ({
      id: 'dz:' + a.id,
      title: a.name,
      thumb: a.picture_xl,
      kind: 'artist',
    })),
  };
}

export async function catalogAlbum(id) {
  const [source, n] = id.split(':');
  if (!/^\d+$/.test(n)) return null;
  if (source === 'apple_al') {
    const [a, ...songs] = await apple('lookup?id=' + n + '&entity=song');
    if (!a) return null;
    return {
      ...release(a),
      copyright: a.copyright,
      artists: splitArtists(a.artistName).map((name,_i,all)=>({name,id:all.length===1 && a.artistId?'itunes:'+a.artistId:null})),
      tracks: resolveTracks(tracksOf(songs.filter(t => t.trackId))),
    };
  }
  const a = await dz('album/' + n);
  if (!a?.title) return null;
  return {
    ...release(a),
    genre: a.genres?.data?.[0]?.name,
    label: a.label,
    artists: [{ name: a.artist.name, id: 'dz:' + a.artist.id }],
    tracks: resolveTracks(tracksOf((a.tracks?.data || []).map(t => ({ ...t, album: a })))),
  };
}

async function readCatalogTrack(id: string) {
  const ref = /^(dz|apple|itunes):([1-9]\d*)$/.exec(id);
  if (!ref) return null;
  const [, source, n] = ref;
  const raw = source === 'dz' ? await dz('track/' + n) : (await apple('lookup?id=' + n))[0];
  const [track] = tracksOf([raw]);
  if (!track || track.id !== (source === 'dz' ? 'dz:' : 'apple:') + n) return null;
  return track;
}

export async function catalogTrack(id: string) {
  const track = await readCatalogTrack(id);
  return track ? resolveTracks([track])[0] : null;
}

export async function recordingCode(id: string, target?: RecordingEvidence) {
  if (!/^dz:\d+$/.test(id)) return null;
  const full = await readCatalogTrack(id);
  if (!full?.isrc || (target && !recordingCompatibility(full, target).ok)) return null;
  return full.isrc;
}

const versions = /\b(?:slowed|reverb|8d|nightcore|sped[ -]+up|mashup|cover|remix|fan[ -]*made|status|shorts|karaoke|lyrical)\b/gi;
export function allowedVersion(candidate, requested) {
  const terms = text => (String(text).toLowerCase().match(versions)||[]).map(t=>t.replace(/[ -]/g,''));
  const allowed = new Set(terms(requested));
  return terms(candidate).every(term=>allowed.has(term));
}

export async function playbackIdentity({id,title,artist,duration,isrc,upload}) {
  const code = normalizeIsrc(isrc);
  const raw = code
    ? await withTimeout(dz('track/isrc:'+code).catch(()=>null),650,null) : null;
  const [hit] = tracksOf([raw]);
  const official = hit?.isrc === code && recordingCompatibility(hit, {title, artist, duration, isrc:code}).ok
    ? hit : null;
  const untrusted=!official && !/^(apple|dz):\d+$/.test(id) && (upload || !isrc);
  const strip=untrusted && !allowedVersion(title,'');
  const base=strip ? title.replace(/\s*[\[(][^\])]*[\])]/g, part=>allowedVersion(part,'')?part:' ').replace(versions,' ').replace(/[\[\]()|+]/g,' ').replace(/[-–—\s]+$/,'').replace(/\s+/g,' ').trim() : title;
  const t=normalizeTrack(official || {title:base,artists:[artist],duration:strip?0:duration,isrc:code});
  return {title:t.title.trim(),primaryArtist:t.artists[0]||artist,durationSec:t.durationSec,isrc:t.isrc};
}

const recordings = new AsyncResolver(new TTLCache({ max: 1500 }), { ttl: 86400000, negativeTtl: 30000 });
type LookupEvidence = RecordingEvidence & { recordingId?: string; revision?: number };

export async function deezerRecording(query: LookupEvidence) {
  const primary = query.artists?.[0] || splitArtists(query.artist)[0];
  const duration = parseDuration(query.durationSec) || parseDuration(query.duration);
  if (!primary || !query.title || !duration) return null;
  const target = { ...query, durationSec: duration };
  // Retrieval may use a short byline. Cache and compare the complete request.
  const key = JSON.stringify(['dz-recording-v2', target]);
  return recordings.resolve(key, () => withTimeout((async () => {
    const q = encodeURIComponent(query.title + ' ' + primary);
    const list = await dz('search/track?q=' + q + '&limit=3');
    const candidates = tracksOf(list?.data).filter(t => recordingCompatibility(t, target).ok);
    const [hit] = rankEligibleRecordings(candidates, target);
    if (!hit) return null;
    const full = hit.isrc ? hit : await readCatalogTrack(hit.id);
    if (!full?.isrc || !recordingCompatibility(full, hit).ok || !recordingCompatibility(full, target).ok) return null;
    return {
      isrc: full.isrc, title: full.title, primaryArtist: full.artists[0],
      album: full.album, durationSec: full.duration,
    };
  })(), 1500, null)).catch(() => null);
}

async function lyricMatch(query) {
  const response = await safeFetch('https://lrclib.net/api/search?q='+encodeURIComponent(query),
    {signal:AbortSignal.timeout(1200)});
  if (!response?.ok) return null;
  const phrase = ' '+normKey(query)+' ';
  for (const hit of await response.json()) {
    const line = (hit.plainLyrics || hit.syncedLyrics || '').split(/\r?\n/)
      .map(s=>s.replace(/^\[[\d:.]+\]\s*/, '').trim())
      .find(s=>(' '+normKey(s)+' ').includes(phrase));
    if (!line || !clean(hit.trackName) || !hit.artistName) continue;
    const q = encodeURIComponent(hit.trackName+' '+hit.artistName);
    const [songs, it] = await Promise.all([dz('search/track?q='+q+'&limit=3'),
      apple('search?term='+q+'&entity=song&limit=3')]);
    const match = [...tracksOf(songs?.data), ...tracksOf(it)].find(t=>
      normKey(t.title) === normKey(hit.trackName) &&
      normKey(t.artists[0]) === normKey(splitArtists(hit.artistName)[0]));
    if (match) return {...match, lyricMatch:line.slice(0,200)};
    break;
  }
  return null;
}
