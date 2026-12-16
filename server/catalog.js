import { AsyncResolver, TTLCache, safeFetch, withTimeout } from './cache.js';
import { normKey, normalizeTrack, splitArtists } from './normalize.js';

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
const apple = async (query) =>
  (await request('https://itunes.apple.com/' + query + '&country=IN&media=music'))?.results || [];
const art = (t) => t.artworkUrl100?.replace('100x100bb', '1000x1000bb');
const unwanted = /\b(?:slowed|reverb|mashup|karaoke|nightcore|fan made|sped up|8d audio|tribute to)\b/i;
const clean = (title) => title && !unwanted.test(title) && !/^[A-Z\d\s!?'-]{16,}$/.test(title);
function track(t) {
  if (t.trackId)
    return {
      id: 'apple:' + t.trackId,
      appleMusicId: String(t.trackId),
      source: 'apple',
      title: t.trackName,
      artists: [t.artistName],
      artistIds: splitArtists(t.artistName).length === 1 && t.artistId ? ['itunes:' + t.artistId] : [],
      album: t.collectionName,
      albumId: t.collectionId ? 'apple_al:' + t.collectionId : null,
      duration: Math.round(t.trackTimeMillis / 1000) || 0,
      thumb: art(t),
      explicit: t.trackExplicitness === 'explicit',
      trackNumber: t.trackNumber,
      discNumber: t.discNumber,
      genre: t.primaryGenreName,
      year: Number(t.releaseDate?.slice(0, 4)),
    };
  return {
    id: 'dz:' + t.id,
    source: 'deezer',
    title: t.title,
    artists: t.contributors?.map((a) => a.name) || [t.artist.name],
    artistIds: ['dz:' + t.artist.id],
    album: t.album?.title,
    albumId: t.album?.id ? 'dz:' + t.album.id : null,
    thumb: t.album?.cover_xl || t.cover,
    duration: t.duration,
    rank: t.rank,
    explicit: !!t.explicit_lyrics,
    isrc: t.isrc,
    trackNumber: t.track_position,
    discNumber: t.disk_number,
  };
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
export function mergeCatalog(list) {
  const keys = new Map(),
    result = [];
  for (const t of list) {
    if (!clean(t.title) || !t.artists[0]) continue;
    const key = normKey(t.title) + '|' + normKey(splitArtists(t.artists[0])[0]);
    const byName = keys.get(key);
    const prev =
      (t.isrc && keys.get(t.isrc)) || (byName?.isrc && t.isrc && t.isrc !== byName.isrc ? null : byName);
    if (prev) {
      if (t.appleMusicId && !prev.appleMusicId)
        Object.assign(prev, {
          appleMusicId: t.appleMusicId,
          genre: t.genre,
          year: t.year,
          title: t.title,
          thumb: t.thumb || prev.thumb,
          trackNumber: t.trackNumber,
          discNumber: t.discNumber,
        });
      prev.isrc ||= t.isrc;
      if (prev.isrc) keys.set(prev.isrc, prev);
      keys.set(key, prev);
    } else {
      result.push(t);
      keys.set(key, t);
      if (t.isrc) keys.set(t.isrc, t);
    }
  }
  return result;
}
const browse = (item) => ({ kind: 'browse', item });
export async function catalog(query, filter = 'all') {
  const q = encodeURIComponent(query),
    term = '?q=' + q + '&limit=18';
  const [artists, songs, albums, it] = await Promise.all([
    dz('search/artist' + term),
    dz('search/track' + term),
    dz('search/album' + term),
    apple('search?term=' + q + '&entity=musicArtist,song,album&limit=25'),
  ]);
  const names = new Map();
  for (const a of artists?.data || [])
    names.set(normKey(a.name), { id: 'dz:' + a.id, title: a.name, thumb: a.picture_xl, kind: 'artist' });
  for (const a of it.filter((a) => a.wrapperType === 'artist'))
    if (!names.has(normKey(a.artistName)))
      names.set(normKey(a.artistName), { id: 'itunes:' + a.artistId, title: a.artistName, kind: 'artist' });
  const exact =
    names.get(normKey(query)) ||
    [...names.values()].find(
      (a) =>
        query.length >= 6 &&
        normKey(a.title).startsWith(normKey(query)) &&
        a.title.length - query.length <= 2,
    );
  const top =
    filter !== 'artists' && filter !== 'albums' && exact?.id.startsWith('dz:')
      ? (await withTimeout(dz('artist/' + exact.id.slice(3) + '/top?limit=15'), 900, null))?.data
      : [];
  const tracks = mergeCatalog(
    [
      ...(top || []),
      ...(songs?.data || []).sort((a, b) => b.rank - a.rank),
      ...it.filter((a) => a.kind === 'song'),
    ].map(track),
  );
  if (exact && !top?.length) {
    const key = normKey(exact.title);
    const match = (t) => t.artists.some((a) => splitArtists(a).some((n) => normKey(n) === key));
    tracks.sort((a, b) => Number(match(b)) - Number(match(a)));
  }
  for (const t of tracks) {
    if(!t.artistIds?.length && names.has(normKey(t.artists[0])))t.artistIds=[names.get(normKey(t.artists[0])).id];
  }
  const releases = new Map();
  for (const a of [...(albums?.data || []), ...it.filter((a) => a.wrapperType === 'collection')].map(
    release,
  ))
    if (clean(a.title)) releases.set(normKey(a.title) + '|' + normKey(a.subtitle), a);
  const rows = [
    ...(exact ? [{ ...browse(exact), top: true }] : []),
    ...tracks.map((track) => ({ kind: 'track', track })),
    ...[...names.values()].filter((a) => a !== exact).map(browse),
    ...[...releases.values()].map(browse),
  ].filter((r) => filter === 'all' || (r.item ? r.item.kind + 's' : 'songs') === filter);
  return rows.length ? { rows, continuation: null } : null;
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
      topSongs: mergeCatalog(songs.filter((t) => t.trackId).map(track)),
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
    topSongs: mergeCatalog((songs?.data || []).map(track)),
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
      artists: splitArtists(a.artistName).map((name,i,all)=>({name,id:all.length===1 && a.artistId?'itunes:'+a.artistId:null})),
      tracks: songs.filter((t) => t.trackId).map(track),
    };
  }
  const a = await dz('album/' + n);
  if (!a?.title) return null;
  return {
    ...release(a),
    genre: a.genres?.data?.[0]?.name,
    label: a.label,
    artists: [{ name: a.artist.name, id: 'dz:' + a.artist.id }],
    tracks: (a.tracks?.data || []).map((t) => track({ ...t, album: a })),
  };
}

export async function catalogTrack(id) {
  const [source, n] = id.split(':');
  if (!/^\d+$/.test(n)) return null;
  const raw = source === 'dz' ? await dz('track/' + n) : (await apple('lookup?id=' + n))[0];
  return raw?.trackId || raw?.artist?.id ? track(raw) : null;
}
export async function recordingCode(id) {
  if (!/^dz:\d+$/.test(id)) return null;
  return (await dz('track/' + id.slice(3)))?.isrc;
}

const versions = /\b(?:slowed|reverb|8d|nightcore|sped[ -]+up|mashup|cover|remix|fan[ -]*made|status|shorts|karaoke|lyrical)\b/gi;
export function allowedVersion(candidate, requested) {
  const terms = text => (String(text).toLowerCase().match(versions)||[]).map(t=>t.replace(/[ -]/g,''));
  const allowed = new Set(terms(requested));
  return terms(candidate).every(term=>allowed.has(term));
}

export async function playbackIdentity({id,title,artist,duration,isrc,upload}) {
  const code=String(isrc||'').replace(/-/g,'').toUpperCase();
  const raw=/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code)
    ? await withTimeout(dz('track/isrc:'+code).catch(()=>null),650,null) : null;
  const official=raw?.artist?.id && raw.title ? track(raw) : null;
  const untrusted=!official && !/^(apple|dz):\d+$/.test(id) && (upload || !isrc);
  const strip=untrusted && !allowedVersion(title,'');
  const base=strip ? title.replace(/\s*[\[(][^\])]*[\])]/g, part=>allowedVersion(part,'')?part:' ').replace(versions,' ').replace(/[\[\]()|+]/g,' ').replace(/[-–—\s]+$/,'').replace(/\s+/g,' ').trim() : title;
  const t=normalizeTrack(official || {title:base,artists:[artist],duration:strip?0:duration,isrc:code});
  return {title:t.title.trim(),primaryArtist:t.artists[0]||artist,durationSec:t.durationSec,isrc:t.isrc};
}
