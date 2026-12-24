import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');
import { resolveAudio, studioSongs } from './audio.ts';
import { curatedHome } from './curated.ts';
import { Hono } from 'hono';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import fs from 'node:fs';
import { etag } from 'hono/etag';
import { TTLCache, AsyncResolver, withTimeout, persistCaches } from './cache.ts';
import * as yt from './yt.ts';
import { recordingDto, recordingStore, providerRef } from './recordings.ts';
import { normKey, isNotArtist, splitArtists, isCompilationAlbum, isYtStill, parseDuration, parseExplicit } from './normalize.ts';
import { catalogTrack, catalogArtist, catalogAlbum, catalog } from './catalog.ts';
import { ytPage } from './search.ts';
import * as saavn from './saavn.ts';
import { normalizeFilter, searchContinuation, searchPage, searchSuggestions } from './search.ts';
import { identify } from './identify.ts';
import { registerProxies, warmOpening } from './proxy.ts';
import { globalTopTracks, globalChartPlaylists } from './globalcharts.ts';
import { artistArt, trackMotionArt, warmAppleCatalog, appleCuratedPlaylists, appleChartSongs, appleNewAlbums, appleAlbumPage, appleCatalogToken, appleCatalogGet } from './appleart.ts';
import { bestOfficialAudioForVideo, extractRequiredFeatures, ranked as rankRecordings, score as scoreRecording, toMatchCandidate } from './match.ts';
import { saavnPlaylist } from './feeds.ts';
import { wikiSocial } from './social.ts';
import { cleanTitle } from './lyrics/text.ts';
import { proxyVideoStream } from './videoStream.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load optional local environment values without a runtime dependency. Real
// deployment secrets should be set in the host's environment variables.
try {
  const envText = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const entry = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!entry || process.env[entry[1]] !== undefined) continue;
    const value = entry[2].replace(/^(['"])(.*)\1$/, '$2').replace(/\s+#.*$/, '');
    process.env[entry[1]] = value;
  }
} catch (err) {
  if (err.code !== 'ENOENT') console.warn('[config] could not read .env:', err.message);
}

const PORT = Number(process.env.PORT || 3000);

const app = new Hono();

/* Process-level guard rails: a weird upstream response must never take the
   whole server down. Log and keep serving. */
process.on('unhandledRejection', (err) => {
  console.error('[process] unhandled rejection:', err instanceof Error ? err.message : err);
});
process.on('uncaughtException', (err) => {
  console.error('[process] uncaught exception:', err?.message || err);
});

/**
 * Every API answer is checked again on the next request.
 *
 * The browser is allowed to keep a response it has already seen, and these
 * answers change shape as the engine improves — an artist's banner went from
 * a square tile to Apple's own photograph, and a stale copy kept the old one
 * on screen for a day. The server caches what it can; the browser should not
 * keep an answer the server would give again.
 */
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-cache');
  const json=c.json.bind(c);
  if (/^\/api\/(?:search|suggest|album|artist|track|home|discovery|charts|radio|playlist|saavn\/search)(?:\/|$)/.test(c.req.path))
    c.json=(payload,...args)=>json(recordingDto(payload),...args);
  await next();
});
// Revalidation without re-sending: the browser asks "still this version?" and gets a 304 with no body.
// Content routes only; media and image proxies stream and must never be buffered for hashing.
for (const route of ['home', 'charts', 'genres', 'genres/playlists', 'playlist', 'album', 'artist', 'search', 'search/page', 'lyrics', 'track']) {
  app.use(`/api/${route}`, etag());
}

app.onError((err, c) => {
  const msg = err?.message || String(err || '');
  if (c.req.raw?.signal?.aborted || /connection was closed|aborted|econnreset/i.test(msg)) {
    return new Response(null, {status: 499});
  }
  console.error(`[api] ${c.req.path}:`, msg);
  return c.json({ error: 'internal' }, 500);
});

app.notFound((c) => c.json({ error: 'not_found' }, 404));

/* CORS-proof asset proxies (images + Range-capable media) */
registerProxies(app);

/* ---------------- caches ---------------- */

const searchCache = new AsyncResolver(new TTLCache({ max: 400, ttl: 10 * 60_000 }), { ttl: 10 * 60_000, staleFor: 20 * 60_000 });
const suggestCache = new AsyncResolver(new TTLCache({ max: 800, ttl: 30 * 60_000 }), { ttl: 30 * 60_000 });
const genreCache = new AsyncResolver(new TTLCache({ max: 10, ttl: 24 * 3600_000 }), { ttl: 24 * 3600_000, staleFor: 7 * 24 * 3600_000 });
const genrePlCache = new AsyncResolver(new TTLCache({ max: 60, ttl: 12 * 3600_000 }), { ttl: 12 * 3600_000, staleFor: 7 * 24 * 3600_000 });
const playlistCache = new AsyncResolver(new TTLCache({ max: 200, ttl: 6 * 3600_000 }), { ttl: 6 * 3600_000, staleFor: 7 * 24 * 3600_000 });
const chartsCache = new AsyncResolver(new TTLCache({ max: 5, ttl: 6 * 3600_000 }), { ttl: 6 * 3600_000, staleFor: 7 * 24 * 3600_000 });
const artistCache = new AsyncResolver(new TTLCache({ max: 300, ttl: 12 * 3600_000 }), { ttl: 12 * 3600_000, staleFor: 7 * 24 * 3600_000 });
const albumCache = new AsyncResolver(new TTLCache({ max: 300, ttl: 12 * 3600_000 }), { ttl: 12 * 3600_000, staleFor: 7 * 24 * 3600_000 });
const trackCache = new AsyncResolver(new TTLCache({ max: 500, ttl: 24 * 3600_000 }), { ttl: 24 * 3600_000, staleFor: 7 * 24 * 3600_000 });
const artworkCache = new AsyncResolver(new TTLCache({ max: 600, ttl: 24 * 3600_000 }), { ttl: 24 * 3600_000 });
// Stream URLs: googlevideo ~6h validity, saavn CDN long-lived — cache 4 hours.
const streamCache = new AsyncResolver(new TTLCache({ max: 600, ttl: 4 * 3600_000 }), { ttl: 4 * 3600_000 });
const streamBindings = new TTLCache<{ generation: number; client?: string }>({ max: 600, ttl: 4 * 3600_000 });
let streamGeneration = 0;

/* ---------------- search ---------------- */
const unavailable = {error:'search_temporarily_unavailable', retryable:true};

/** GET /api/search/page?q=&filter=all|songs|videos|albums|artists|playlists|saavn */
app.get('/api/search/page', async (c) => {
  const q = String(c.req.query('q') || '').trim();
  const rawFilter = String(c.req.query('filter') || 'all').toLowerCase();
  if (rawFilter === 'saavn') {
    if (!q) return c.json({ query: q, filter: 'saavn', rows: [], continuation: null });
    const saavnTracks = await saavn.saavnSearch(q, 30);
    const rows = saavnTracks.map((track) => ({ kind: 'track', track }));
    return c.json({ query: q, filter: 'saavn', rows, continuation: null });
  }
  const filter = normalizeFilter(rawFilter);
  if (!q) return c.json({ query: q, filter, rows: [], continuation: null });
  const page = await searchPage(q,filter);
  if (!page) return c.json(unavailable,503);
  return c.json({query:q,filter,...page});
});

app.get('/api/search/more', async (c) => {
  const token = c.req.query('token')?.trim();
  const query = c.req.query('q')?.trim();
  const filter = c.req.query('filter')?.toLowerCase();
  const page = query && token && filter === normalizeFilter(filter)
    ? await searchContinuation(token,filter,query) : undefined;
  if (page === undefined) return c.json({error:'invalid_search_continuation'},400);
  if (!page) return c.json(unavailable,503);
  return c.json({query,filter,...page});
});

for (const path of ['/api/suggest','/api/search/typeahead']) {
  app.get(path, async (c) => {
    const q = c.req.query('q')?.trim();
    if (!q) return c.json({items:[],rows:[]});
    const result = await searchSuggestions(q);
    if (!result) return c.json(unavailable,503);
    return c.json(result);
  });
}

app.get('/api/search', async (c) => {
  const q = String(c.req.query('q') || '').trim();
  const type = String(c.req.query('type') || 'songs').toLowerCase();
  if (!q) return c.json({ query: q, type, results: [] });
  const limit = Math.min(parseInt(c.req.query('limit') || '20', 10) || 20, 40);
  const filter = normalizeFilter(type);
  const page = await searchPage(q,filter === 'all' ? 'songs' : filter);
  if (!page) return c.json(unavailable,503);
  const results = page.rows
    .filter((row) => (row.kind === 'browse' ? filter !== 'all' && filter !== 'songs' : true))
    .map((row) => (row.kind === 'browse' ? row.item : row.track))
    .slice(0, limit);
  return c.json({ query: q, type, results, partial:page.partial, stale:page.stale });
});

/* ---------------- streaming ---------------- */

app.get('/api/audio/warm/:id',async c=>{
  const params=new URLSearchParams(new URL(c.req.url).search);
  params.set('id',c.req.param('id'));
  params.delete('refresh');
  const path='/api/stream';
  const result=await app.request(path+'?'+params);
  if(!result.ok)return result;
  let stream=await result.json();
  if(stream.proxy && stream.url) {
    // Only the first spotlight and the immediate next song qualify for a
    // bounded full transfer. Hover requests only warm the opening fragment.
    const full = params.get("next") === "1" && stream.contentLength > 0 && stream.contentLength <= 6*1024*1024;
    const load = async () => app.request(stream.proxy, {
      headers:{Range:full ? "bytes=0-" : "bytes=0-262143"},
      signal:AbortSignal.timeout(12000)
    });
    if (full) {
      // Confirm headers before caching the URL in the player. A CDN rejection
      // is recoverable here, before the listener clicks play.
      let response = await load().catch(()=>null);
      if (response?.status === 403 || response?.status === 401) {
        await response.body?.cancel();
        params.set("refresh","1");
        const retry = await app.request(path+"?"+params);
        if (!retry.ok) return retry;
        stream = await retry.json();
        response = stream.contentLength > 0 && stream.contentLength <= 6*1024*1024
          ? await load().catch(()=>null) : null;
      }
      void response?.body?.pipeTo(new WritableStream()).catch(()=>{});
    } else {
      void warmOpening(stream,load).catch(()=>null);
    }
  }
  return c.json(stream);
});

app.get('/api/stream', async (c) => {
  const id = String(c.req.query('id') || '').trim();
  const rawTitle = String(c.req.query('title') || '').trim();
  const rawArtist = String(c.req.query('artist') || '').trim();
  const album = String(c.req.query('album') || '').trim();
  const duration = parseDuration(c.req.query('duration'));
  if (!id) return c.json({ error: 'id required' }, 400);
  const refresh = c.req.query('refresh') === '1';
  const preferOpus = c.req.query('codec') === 'opus';
  // The row is somebody's upload rather than the catalogue's own audio.
  const isUpload = c.req.query('upload') === '1';
  const videoAudio = c.req.query('videoAudio') === '1';
  const source = c.req.query('source');
  if (videoAudio && (!/^[\w-]{11}$/.test(id) || (source && source !== 'yt'))) {
    return c.json({ error: 'invalid_video_reference' }, 400);
  }
  const isExplicit = parseExplicit(c.req.query('explicit')) ?? null;

  const playlist = c.req.query('playlist') === '1' && /^[\w-]{11}$/.test(id);

  // Resolve legacy IDs and stale redirects locally. Client metadata never
  // registers a provider alias or changes a recording in the store.
  const ref = providerRef(source, videoAudio ? 'video' : 'track', id);
  const requested = c.req.query('recordingId')?.trim();
  const known = ref && recordingStore().lookup(ref);
  const canonical = requested && recordingStore().canonical(requested);
  if (known && canonical && known !== canonical) return c.json({error:'recording_mismatch'},409);
  const track = {
    id, title: rawTitle, artist: rawArtist, album, duration, isUpload, playlist, videoAudio,
    officialVideo: playlist && c.req.query('omv') === '1',
    explicit: isExplicit, preferOpus, source,
    recordingId: known || undefined,
    language: c.req.query('language')?.trim() || undefined,
    edition: c.req.query('edition')?.trim() || undefined,
    subtitle: c.req.query('subtitle')?.trim() || undefined,
    isrc: String(c.req.query('isrc') || '').trim() || undefined,
  };
  // Keep exact durations and all edit/intent evidence. Refresh must bypass both
  // cached streams and any earlier warm request that is still resolving.
  const identity = JSON.stringify(['audio-v2', track]);
  const previous = streamBindings.get(identity);
  const failedClient = refresh ? previous?.client ?? (track.officialVideo ? 'yt' : undefined) : undefined;
  const binding = !previous || refresh
    ? streamBindings.set(identity, { generation: ++streamGeneration })
    : previous;
  if (refresh && previous) {
    streamCache.cache.delete(String(previous.generation));
  }

  const out = await streamCache.resolve(String(binding.generation), async () => {
    const stream = await resolveAudio(track, failedClient);
    if (!stream) return null;
    binding.client = stream.client || stream.source;
    const params = new URLSearchParams({ url: stream.url });
    if (stream.contentLength > 0) params.set('size', String(stream.contentLength));
    const { url, source, mime, bitrate, client, contentLength, videoId, isVideoCut,
      recordingId, mediaId, mode, reason } = stream;
    return { url, source, mime, bitrate, client, contentLength, videoId, isVideoCut,
      recordingId, mediaId, mode, reason, proxy: '/api/media?' + params };
  });

  if (!out) {
    return c.json(
      {
        error: 'no_stream',
        hint: 'No verified playable stream was available for this recording.',
      },
      503,
    );
  }
  return c.json(out);
});

/** GET /api/saavn/search?q= — dedicated saavn search (browse the Indian catalog). */
app.get('/api/saavn/search', async (c) => {
  const q = String(c.req.query('q') || '').trim();
  if (!q) return c.json({ results: [] });
  const results = await searchCache.resolve(`sv:${q.toLowerCase()}`, async () => {
    const raw = await saavn.saavnSearch(q, 25);
    return raw?.length ? raw.map((t) => ({ ...t, encrypted: undefined })) : null;
  });
  return c.json({ results: results || [] });
});

/** GET /api/saavn/stream?id= */
app.get('/api/saavn/stream', c => app.request('/api/stream'+new URL(c.req.url).search));

/* ---------------- official music video streaming ---------------- */

app.get('/api/mv/resolve', async (c) => {
  const id = String(c.req.query('id') || '').trim();
  const title = String(c.req.query('title') || '').trim();
  const artist = String(c.req.query('artist') || '').trim();
  const album = String(c.req.query('album') || '').trim();
  const duration = parseFloat(c.req.query('duration') || '0') > 0 ? parseFloat(c.req.query('duration') || '0') : 0;
  if (!title && !id) return c.json({ error: 'title or id required' }, 400);

  const mv = await yt.resolveMusicVideo(title, artist, id, {
    album, duration, mvVideoId: c.req.query('mvVideoId'), isVideo: c.req.query('video') === '1',
  });
  return c.json(mv?.videoId ? mv : { videoId: null, available: false, title, thumbnail: '' });
});

app.on(['GET', 'HEAD'], '/api/video/:id', async (c) => {
  const id = String(c.req.param('id') || '').trim();
  if (!id) return c.json({ error: 'id required' }, 400);
  const refresh = c.req.query('refresh') === '1';
  return await proxyVideoStream(id, c.req.header('range'), c.req.method, c.req.raw?.signal, refresh);
});

/* ---------------- browse: genres, charts, playlists, radio ---------------- */

app.get('/api/genres', async (c) => {
  const cats = await genreCache.resolve('genres', () => yt.genreCategories());
  return c.json({ categories: cats || [] });
});

app.get('/api/genres/playlists', async (c) => {
  const params = String(c.req.query('params') || '');
  if (!params) return c.json({ error: 'params required' }, 400);
  const result = await genrePlCache.resolve(`gpl:${params}`, () => yt.genrePlaylists(params));
  return c.json({ items: result?.items || [], sections: result?.sections || [] });
});

app.get('/api/charts', async (c) => {
  const [global, c2] = await Promise.all([
    globalTopTracks(50),
    chartsCache.resolve('charts', () => yt.chartsContent()).catch(() => null),
  ]);
  const tracks = (global && global.length > 0) ? global : (c2?.tracks || []);
  const items = (c2?.playlists && c2.playlists.length > 0) ? c2.playlists : globalChartPlaylists();
  return c.json({ tracks, items });
});


/**
 * GET /api/home — everything the home page needs, in ONE request.
 *
 * The page used to open four cold requests (charts, global charts, genres, curated rows), each stuck behind
 * its own upstream. Now they run together, each bounded to 4 s and individually allowed to fail, and the
 * assembled answer is cached stale-while-revalidate and persisted: after the first visit the page paints
 * from a snapshot while the fresh one is fetched.
 */
const homeCache = new AsyncResolver(new TTLCache({ max: 4, ttl: 10 * 60_000 }), { ttl: 10 * 60_000, staleFor: 24 * 3600_000, negativeTtl: 8_000 });
const part = (promise, fallback, timeoutMs = 5_000) => withTimeout(Promise.resolve(promise).catch(() => fallback), timeoutMs, fallback);

import {discovery} from './discovery.ts';
const discoveryCache = new AsyncResolver(new TTLCache({max:24,ttl:600000}), {ttl:600000,staleFor:3600000,negativeTtl:15000});
app.get('/api/discovery',async c=>{
  const mood=(c.req.query('mood')||'').trim().slice(0,40);
  const result=await discoveryCache.resolve('music:'+mood,()=>part(discovery(mood),null,8500));
  return result?c.json(result):c.json({error:'feed_unavailable'},503);
});

async function buildHome() {
  const [appleSongs, appleAlbums, ytAlbums, global, genres, curated, charts, applePlaylists] = await Promise.all([
    part(appleChartSongs(20), [], 6_500),
    part(appleNewAlbums(16), [], 6_500),
    part(yt.newReleasesAlbums(16), [], 5_000),
    part(globalTopTracks(20), [], 5_000),
    part(genreCache.resolve('genres', () => yt.genreCategories()), null, 5_000),
    part(curatedHome(), null, 5_000),
    part(chartsCache.resolve('charts', () => yt.chartsContent()), null, 5_000),
    part(appleCuratedPlaylists(), [], 6_500),
  ]);
  const primaryTracks = (appleSongs && appleSongs.length > 0)
    ? appleSongs
    : (global && global.length > 0)
      ? global
      : (charts?.tracks || []);
  const chartItems = (charts?.playlists && charts.playlists.length > 0) ? charts.playlists : globalChartPlaylists();
  const seenAlbums = new Set();
  const newReleases = [...(appleAlbums || []), ...(ytAlbums || [])].filter((a) => {
    const key = String(a?.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (!key || seenAlbums.has(key)) return false;
    seenAlbums.add(key);
    return true;
  }).slice(0, 20);

  const out = {
    charts: { tracks: primaryTracks, items: chartItems },
    global: { tracks: primaryTracks },
    newReleases,
    genres: { categories: genres || [] },
    curated: { rows: curated?.rows || [] },
    apple: { playlists: applePlaylists || [] },
  };
  const empty = !out.charts.tracks.length && !out.global.tracks.length && !out.newReleases.length && !out.curated.rows.length && !out.apple.playlists.length;
  return empty ? null : out; // nothing at all is a miss, not an answer to keep
}

app.get('/api/home', async (c) => {
  const data = await homeCache.resolve(
    'home:v3',
    buildHome,
    (v) => (v && (!v.apple?.playlists?.length || !v.newReleases?.length) ? 30_000 : 10 * 60_000),
  );
  return c.json(
    data || {
      charts: { tracks: [], items: [] },
      global: { tracks: [] },
      newReleases: [],
      genres: { categories: [] },
      curated: { rows: [] },
      apple: { playlists: [] },
    },
  );
});

app.get('/api/playlist', async (c) => {
  const id = String(c.req.query('id') || '');
  if (!id) return c.json({ error: 'id required' }, 400);

  // An Apple Music playlist (pl.***) — resolve directly via Apple catalog API
  if (id.startsWith('pl.')) {
    const cachedApple = await playlistCache.resolve(`apple_pl:${id}`, async () => {
      const token = await appleCatalogToken();
      if (!token) return null;
      const data = await appleCatalogGet(`https://amp-api.music.apple.com/v1/catalog/us/playlists/${id}`, token);
      const p = data?.data?.[0];
      if (!p) return null;
      const rawTracks = p.relationships?.tracks?.data || [];
      const tracks = rawTracks.filter(row => /^\d+$/.test(row?.id)).map((t) => {
        const attr = t.attributes || {};
        const art = attr.artwork?.url;
        const thumb = art ? art.replace('{w}x{h}', '600x600') : null;
        return {
          id: `apple:${t.id}`,
          appleMusicId: t.id ? String(t.id) : undefined,
          title: attr.name || '',
          artists: splitArtists(attr.artistName || ''),
          album: attr.albumName || '',
          duration: Math.round((attr.durationInMillis || 0) / 1000),
          thumb,
          explicit: parseExplicit(attr.contentRating),
          isrc: attr.isrc || null,
          source: 'apple',
        };
      }).filter((t) => t.title);

      const art = p.attributes?.artwork?.url;
      const thumb = art ? art.replace('{w}x{h}', '600x600') : null;
      return {
        id,
        title: p.attributes?.name || 'Apple Music Playlist',
        subtitle: p.attributes?.curatorName || 'Apple Music',
        thumb,
        tracks,
        source: 'apple',
      };
    });
    if (cachedApple) return c.json(cachedApple);
  }

  // A numeric id is a JioSaavn playlist — handle directly without stalling on YouTube
  if (/^\d+$/.test(id)) {
    const regional = await playlistCache.resolve(`saavn_pl:${id}`, () => saavnPlaylist(id));
    if (regional) return c.json(regional);
  }

  // First paint must not wait on a long playlist's continuation pages: answer with page one
  // (≈1 round trip) and finish the rest behind it. The client asks again with full=1 and
  // finds the complete list already cached.
  const wantFull = c.req.query('full') === '1';
  const fullKey = `pl3:${id}`;
  let pl;
  if (wantFull || playlistCache.cache.get(fullKey) !== undefined) {
    pl = await playlistCache.resolve(fullKey, () => yt.getPlaylist(id));
  } else {
    pl = await playlistCache.resolve(`pl3-page:${id}`, () => yt.getPlaylist(id, { pages: 0 }));
    if (pl && !pl.partial) {
      playlistCache.cache.set(fullKey, pl);
    } else if (pl?.partial) {
      playlistCache.warm(fullKey, () => yt.getPlaylist(id));
    }
  }
  if (pl) return c.json(pl);
  return c.json({ error: 'not_found' }, 404);
});

app.get('/api/radio', async (c) => {
  const id = String(c.req.query('id') || '').trim();
  const title = String(c.req.query('title') || '').trim();
  const artist = String(c.req.query('artist') || '').trim();
  const album = String(c.req.query('album') || '').trim();
  const duration = parseFloat(c.req.query('duration') || '0') > 0 ? parseFloat(c.req.query('duration') || '0') : 0;
  let seedId = id;
  if (!seedId && title) {
    // JioSaavn remains the preferred source for the selected track. Resolve
    // its matching official YouTube Music song only as a seed for YouTube's
    // own recommendation queue for catalog songs.
    const hits = await yt.searchSongs(`${title} ${artist}`.trim(), 10);
    seedId = studioSongs(hits, title, artist, album, duration)[0]?.id || '';
  }
  if (!seedId) return c.json({ tracks: [] });
  const tracks = await searchCache.resolve(`radio:${seedId}`, () => yt.getRadio(seedId));
  return c.json({ tracks });
});

/** Lightweight track card for share links (/t/:id) — metadata only. */
app.get('/api/track', async (c) => {
  const id = String(c.req.query('id') || '');
  if (!id) return c.json({ error: 'id required' }, 400);
  const t = await trackCache.resolve(`tk:${id}`, () => /^(apple|itunes|dz):\d+$/.test(id)?catalogTrack(id):yt.getTrackCard(id));
  if (!t) return c.json({ error: 'not_found' }, 404);
  return c.json(t);
});

/* ---------------- artist / album / identity ---------------- */

const entities = new AsyncResolver(new TTLCache({max:500}),{ttl:3600000});
async function resolveEntity(kind,name,artist='') {
  return entities.resolve(JSON.stringify([kind,name,artist]),async()=>{
    const page=await searchPage((name+' '+artist).trim(),kind+'s');
    const matches=page?.rows.filter(r=>normKey(r.item?.title)===normKey(name)) || [];
    return matches.find(r=>!artist || normKey(r.item.subtitle).includes(normKey(artist)))?.item || null;
  });
}
for(const kind of ['album','artist']) app.get('/api/'+kind+'/resolve',async c=>{
  const name=c.req.query(kind==='album'?'title':'name')?.trim();
  if(!name) return c.json({error:'missing_name'},400);
  const item=await resolveEntity(kind,name,c.req.query('artist'));
  return item?c.json(item):c.json({error:'not_found'},404);
});

const wikiHandles = new AsyncResolver(new TTLCache({max:500}), {ttl:86400000});
const handlesFor = name => wikiHandles.resolve(name, () => wikiSocial(name), links => Object.keys(links).length ? 86400000 : 60000);
async function artistPage(id,preview) {
  const external=/^(dz|itunes):\d+$/.test(id);
  const seed=external?await catalogArtist(id):null;
  if(external && !seed) return null;
  if(seed && preview) {
    const cached = !seed.topSongs.length && await searchPage(seed.name,'songs');
    if(!seed.topSongs.length && cached)seed.topSongs=cached.rows.flatMap(r=>r.track?.artistIds?.includes(id)?[r.track]:[]);
    return {...seed,preview:true};
  }
  const handles=seed && handlesFor(seed.name);
  const channel=seed?await entities.resolve('channel:'+normKey(seed.name),async()=>{
    const data=await ytPage(seed.name,'artists').catch(()=>null);
    return data?.rows.find(r=>normKey(r.item?.title)===normKey(seed.name))?.item || null;
  }):null;
  const uc=seed?channel?.id:id;
  const page=uc?await yt.getArtistPage(uc,{preview}):null;
  if (page?.preview) {
    if (page.name && page.name !== 'Artist') void handlesFor(page.name);
    return page;
  }
  if(!page && !seed) return null;
  const result={preview:false, social:undefined, portrait:false, ...seed,...page,id};
  result.listeners ||= channel?.subtitle?.match(/([\d,.]+\s*[KMB]?)\s*monthly audience/i)?.[1];
  const social = handles || handlesFor(result.name);
  if(seed && !page?.thumb) Object.assign(result,{thumb:seed.thumb,portrait:true});
  if(seed && page?.thumb) result.portrait=false;
  if(!result.preview) {
    const extra=seed || (!page.topSongs.length || !page.thumb ? await resolveEntity('artist',page.name).then(a=>a?.id.includes(':')?catalogArtist(a.id):null) : null);
    for(const key of ['topSongs','discography','similar','thumb']) if(!result[key]?.length && extra?.[key]) result[key]=extra[key];
    if(!page && seed) result.description=await yt.wikipediaBio(seed.name);
    if(result.name && (!result.topSongs?.length || !result.discography?.length)){
      const catalogPage=await catalog(result.name).catch(()=>null);
      if(!result.topSongs?.length)result.topSongs=catalogPage?.rows.flatMap(r=>r.track?[r.track]:[])||[];
      if(!result.discography?.length)result.discography=catalogPage?.rows.flatMap(r=>r.item?.kind==='album'?[r.item]:[])||[];
    }
    result.social = {...await social, ...page?.social};
    result.genre ||= extra?.genre || result.topSongs?.find(t=>t.genre)?.genre;
  }
  return result;
}
app.get('/api/artist',async c=>{
  const id=c.req.query('id');
  if(!id) return c.json({error:'id required'},400);
  const key='artist6:'+id;
  const page=c.req.query('preview')==='1' && !artistCache.cache.peek(key)
    ? await artistPage(id,true) : await artistCache.resolve(key,()=>artistPage(id,false),a=>a?.listeners && a?.sections?.length?undefined:60000);
  return page?c.json({...page,description:page.description?.replace(/(?:\s*(?:[-–—|©]\s*)?(?:from wikipedia\b|source:\s*wikipedia\b|description (?:provided )?by wikipedia\b|(?:licensed under (?:the )?)?cc[- ]by[- ]sa\b|text is available under the creative commons\b))[\s\S]*$/i,'').trim()}):c.json({error:'not_found'},404);
});

app.get('/api/album',async c=>{
  const id=c.req.query('id');
  if(!id) return c.json({error:'id required'},400);
  const page=await albumCache.resolve('album3:'+id,async()=>{
    const a=/^(apple_al|dz):\d+$/.test(id)?await catalogAlbum(id) || (id.startsWith('apple_al:')?await appleAlbumPage(id):null):await yt.getAlbumPage(id);
    if(!a) return null;
    const artist=a.artists?.[0]?.name || a.tracks[0]?.artists[0] || '';
    const title=a.title.replace(/\s*[[(](?:deluxe|explicit|clean|expanded).*$/i,'');
    const [description,related]=await Promise.all([('description' in a && a.description) || yt.wikipediaBio(title+' (album)'),catalog(title+' '+artist,'albums').catch(()=>null)]);
    const versions=(related?.rows||[]).map(r=>r.item).filter(v=>v.id!==id && normKey(v.subtitle).includes(normKey(artist)) && normKey(v.title).startsWith(normKey(title)));
    return {...a,description,versions,genre:('genre' in a && a.genre) || versions.find(v=>v.genre)?.genre};
  });
  return page?c.json(page):c.json({error:'not_found'},404);
});

// Resolve authentic official square studio album art (JioSaavn -> iTunes 1200x1200bb -> YouTube Music 1080x1080).
// Ensures tracks from video playlists show official sleeve artwork instead of 16:9 video stills.
app.get('/api/artwork', async (c) => {
  const rawTitle = String(c.req.query('title') || '').trim();
  const rawArtist = String(c.req.query('artist') || '').trim();
  let album = String(c.req.query('album') || '').trim();
  const duration = parseFloat(c.req.query('duration') || '0') > 0 ? parseFloat(c.req.query('duration') || '0') : 0;
  if (!rawTitle) return c.json({ error: 'title required' }, 400);

  let title = rawTitle;
  let artist = rawArtist;
  const featList = extractRequiredFeatures(rawTitle);
  const featArtist = featList.join(', ');
  if (rawTitle.includes('|')) {
    const parts = rawTitle.split('|').map((p) => p.trim()).filter(Boolean);
    title = cleanTitle(parts[0], rawArtist);
    if (!album && parts[1] && !isNotArtist(parts[1])) {
      album = parts[1];
    }
  } else if (!artist && rawTitle.includes(' - ')) {
    const parts = rawTitle.split(/\s*[-–—]\s*/);
    artist = parts[0].trim();
    title = cleanTitle(parts.slice(1).join(' - '), artist);
  } else {
    title = cleanTitle(rawTitle, rawArtist);
  }
  if (featArtist && !artist.toLowerCase().includes(featArtist.toLowerCase())) {
    artist = artist ? `${artist}, ${featArtist}` : featArtist;
  }

  const omv = c.req.query('omv') || '';
  const key = [omv, title, artist, album, duration ? Math.round(duration) : ''].join('|').toLowerCase();
  const result = await artworkCache.resolve(`art:v2:${key}`, async () => {
    const target = { title, artist, album: album || null, durationSec: duration || null };
    const upscaleYt = (u) => yt.hiRes(u);

    if (/^[\w-]{11}$/.test(omv)) {
      const paired = await yt.linkedCounterpart(omv, 'ATV').catch(() => null);
      const thumb = upscaleYt(paired?.thumbnail?.thumbnails?.at(-1)?.url);
      if (thumb && !isYtStill(thumb)) return { thumb, candidates: [{ source: 'YouTube', thumb }] };
    }
    // Race all 3 studio artwork providers in parallel and verify with match.js scoring
    const itunesTask = (async () => {
      try {
        const itunesQuery = [title, artist || album].filter(Boolean).join(' ');
        const token = await withTimeout(appleCatalogToken().catch(() => null), 1200, null);
        if (token) {
          const ampUrl = `https://amp-api.music.apple.com/v1/catalog/us/search?term=${encodeURIComponent(itunesQuery)}&types=songs&limit=10`;
          const ampBody = await withTimeout(appleCatalogGet(ampUrl, token), 1800, null);
          const songs = ampBody?.results?.songs?.data || [];
          if (songs.length) {
            const candidates = songs
              .filter((s) => s?.attributes?.artwork?.url)
              .map((s) => {
                const a = s.attributes;
                const artUrl = a.artwork.url.replace('{w}', '1200').replace('{h}', '1200').replace('{f}', 'jpg');
                return toMatchCandidate({
                  title: a.name || '',
                  artists: [a.artistName || ''],
                  album: a.albumName || '',
                  duration: a.durationInMillis ? a.durationInMillis / 1000 : 0,
                  thumb: artUrl,
                });
              })
              .filter(Boolean);
            return rankRecordings(candidates, target)
              .filter((b) => scoreRecording(b, target) >= 45)
              .map((b) => ({ source: 'Apple', thumb: b.thumb, album: b.album || null, isComp: isCompilationAlbum(b.album) }));
          }
        }
        const res = await withTimeout(
          fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(itunesQuery)}&entity=song&limit=10`),
          1800,
          null
        );
        if (!res?.ok) return [];
        const data = await res.json().catch(() => null);
        const candidates = (data?.results || [])
          .filter((r) => r?.artworkUrl100)
          .map((r) =>
            toMatchCandidate({
              title: r.trackName || '',
              artists: [r.artistName || ''],
              album: r.collectionName || '',
              duration: r.trackTimeMillis ? r.trackTimeMillis / 1000 : 0,
              thumb: r.artworkUrl100.replace('100x100bb', '1200x1200bb'),
            })
          )
          .filter(Boolean);
        return rankRecordings(candidates, target)
          .filter((b) => scoreRecording(b, target) >= 45)
          .map((b) => ({ source: 'Apple', thumb: b.thumb, album: b.album || null, isComp: isCompilationAlbum(b.album) }));
      } catch {}
      return [];
    })();

    const ytTask = (async () => {
      try {
        const queryArtists = splitArtists(artist).slice(0, 2).join(' ');
        const yHits = await withTimeout(yt.searchSongs(`${title} ${queryArtists}`.trim(), 6), 1800, []);
        const studioHits = yHits
          .filter((t) => !t.isUpload && t.thumb && !isYtStill(t.thumb))
          .map(toMatchCandidate)
          .filter(Boolean);
        let hits = rankRecordings(studioHits, target).filter((b) => scoreRecording(b, target) >= 45);
        if (!hits.length) {
          const recovered = bestOfficialAudioForVideo(studioHits, { ...target, isVideo: true });
          if (recovered) hits = [recovered];
        }
        return hits.map((b) => ({ source: 'YouTube', thumb: upscaleYt(b.thumb), album: b.album || null, isComp: isCompilationAlbum(b.album) }));
      } catch {}
      return [];
    })();

    const saavnTask = (async () => {
      try {
        const match = await withTimeout(
          saavn.findSaavnMatch(title, artist, { album, duration }),
          1800,
          null
        );
        if (match?.thumb) {
          return [{ source: 'JioSaavn', thumb: match.thumb, album: match.album || null, isComp: isCompilationAlbum(match.album) }];
        }
      } catch {}
      return [];
    })();

    const [itunesList, ytList, saavnList] = await Promise.all([itunesTask, ytTask, saavnTask]);
    const all = [...ytList, ...itunesList, ...saavnList];
    const nonComp = all.filter((c) => !c.isComp);
    const pool = nonComp.length ? nonComp : all;
    const deduped = [];
    const seen = new Set();
    for (const item of pool) {
      if (!item.thumb || seen.has(item.thumb)) continue;
      seen.add(item.thumb);
      deduped.push({ source: item.source, thumb: item.thumb, album: item.album });
    }
    const primary =
      deduped.find((c) => c.source === 'YouTube') ||
      deduped.find((c) => c.source === 'Apple') ||
      deduped[0] ||
      null;
    return { thumb: primary?.thumb || null, candidates: deduped };
  });
  c.header('Cache-Control', 'public, max-age=604800, stale-while-revalidate=2592000');
  return c.json(result || { thumb: null, candidates: [] });
});

/**
 * Apple's own artist banner: the hero photograph, the title logo typeset
 * over it, and the looping motion clip. Progressive enhancement — the
 * YouTube header stays underneath when Apple has nothing for the artist.
 */
app.get('/api/apple-artist', async (c) => {
  const name = String(c.req.query('name') || '').trim();
  if (!name) return c.json({ error: 'name required' }, 400);
  const empty = { hero: null, logo: null, motion: null, wideMotion: null, preview: null, widePreview: null };
  try {
    // Apple is progressive artwork. Keep the YouTube banner responsive while
    // its uncached page lookup continues and fills the server cache.
    const art = await withTimeout(artistArt(name), 4_500, undefined);
    if (art === undefined) return c.json({ ...empty, transient: true });
    return c.json(art || empty);
  } catch (err) {
    console.warn('[apple] artist artwork request failed:', err?.message || err);
    // Don't turn an optional Apple enhancement into a failing artist page.
    return c.json({ ...empty, transient: true });
  }
});

/** Use the artist card, never an album cover or motion preview. */
app.get('/api/artist-images', async (c) => {
  const name = String(c.req.query('name') || '').trim();
  if (!name) return c.json({ error: 'name required' }, 400);
  const id = c.req.query('id') || '';
  const images = await suggestCache.resolve('portrait:' + JSON.stringify([id, name]), async () => {
    const page = await ytPage(name, 'artists');
    const cards = page?.rows.map(row => row.item).filter(item => item?.kind === 'artist' && item.thumb) || [];
    const matches = cards.filter(item => normKey(item.title) === normKey(name));
    const card = id.startsWith('UC') ? cards.find(item => item.id === id)
      : matches.length === 1 ? matches[0] : null;
    return card ? [card.thumb] : null;
  });
  return c.json({ images: images || [] });
});

/** Apple album motion for the full-screen player; falls back to 30s Apple MV preview when no motion art exists. */
app.get('/api/apple/motion', async c => {
  const { title, album } = c.req.query();
  const artist = c.req.query('artist') || (c.req.query('artists') || '').split('|')[0] || '';
  if (!title) return c.json({ error: 'title required' }, 400);
  const art = await withTimeout(trackMotionArt({ title, artist, album }).catch(() => null), 8500, null);
  return c.json(art || { url: null });
});

/** Song identity: canonical metadata + ISRC (iTunes × Deezer × lrc.red). */
app.get('/api/identify', async (c) => {
  const title = String(c.req.query('title') || '').trim();
  if (!title) return c.json({ error: 'title required' }, 400);
  const expParam = c.req.query('explicit');
  const isExplicit = expParam === '1' || expParam === 'true' ? true : expParam === '0' || expParam === 'false' ? false : null;
  const out = await identify({
    title,
    artist: String(c.req.query('artist') || '').trim(),
    album: String(c.req.query('album') || '').trim() || undefined,
    duration: parseDuration(c.req.query('duration')) || undefined,
    isrc: c.req.query('isrc'), language: c.req.query('language'), edition: c.req.query('edition'),
    subtitle: c.req.query('subtitle'), source: c.req.query('source'), albumId: c.req.query('albumId'),
    recordingId: c.req.query('recordingId'), revision: Number(c.req.query('revision')) || undefined,
    isExplicit,
  });
  return c.json(out || { isrc: null, canonical: null, confidence: 0, sources: [] });
});

/* ---------------- lyrics (mounted in Phase 2) ---------------- */

try {
  const { registerLyricsRoutes } = await import('./lyrics/index.ts');
  registerLyricsRoutes(app);
  console.log('[api] lyrics engine mounted');
} catch (err) {
  console.warn('[api] lyrics engine not available yet:', err.message);
}

/* ---------------- static frontend + SPA fallback ---------------- */

// An unknown API path is a 404 in JSON, never the HTML shell.
app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

const DIST = path.join(__dirname, '..', 'dist');
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('\n  [!] No frontend build found. Run:  bun run build\n');
}

const { serveStatic, spaFallback } = await import('./static.ts');
app.use('*', serveStatic(DIST));
app.get('*', spaFallback(DIST));

/* ---------------- warm start ---------------- */

const DATA_DIR = path.join(__dirname, '..', 'data');
const lyricCaches = (await import('./lyrics/index.ts')).lyricsPersist();
// Not awaited: the site starts answering first; warm caches fill in behind it.
const warm = persistCaches(path.join(DATA_DIR, 'cache', 'recordings-v2'), {
  ...lyricCaches,
  genre: genreCache.cache,
  genrePl: genrePlCache.cache,
  playlist: playlistCache.cache,
  charts: chartsCache.cache,
  home: homeCache.cache,
  artist: artistCache.cache,
  album: albumCache.cache,
  track: trackCache.cache,
}, { project: (name, rows) => name in lyricCaches ? rows : recordingDto(rows, true) });
warm.catch(() => {});

/* ---------------- boot ---------------- */

export { app };

// Deliberately no `export default { port, fetch }`: Bun auto-serves that, and
// the explicit Bun.serve below would then fail to bind the same port.

if (typeof Bun !== 'undefined') {
  const server = Bun.serve({
    port: PORT,
    fetch: app.fetch,
    // Keep-alive a little longer than the default: the browser reuses
    // connections for the asset and API calls that follow a navigation.
    idleTimeout: 60,
    development: false,
  });
  console.log(`\n  VYUNE ▶ http://localhost:${server.port}  (Bun + Hono, React build)\n`);
} else {
  // Node fallback, for a machine without Bun. Same Hono app, same routes.
  const { createServer } = await import('node:http');
  const { Readable } = await import('node:stream');
  createServer(async (req, res) => {
    const origin = `http://${req.headers.host || 'localhost'}`;
    const url = new URL(req.url || '/', origin);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
      else if (v != null) headers.set(k, String(v));
    }
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const body = hasBody ? await new Response(Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>).arrayBuffer() : undefined;
    const response = await app.fetch(new Request(url, { method: req.method, headers, body }), {});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) {
      for await (const chunk of response.body) res.write(chunk);
    }
    res.end();
  }).listen(PORT, () => {
    console.log(`\n  VYUNE ▶ http://localhost:${PORT}  (Node + Hono, React build)\n`);
  });
}

// Pre-warm the InnerTube session & visitorData so first search and first stream are instant.
yt.getYT().then(() => {
  console.log('[yt] session ready');
  yt.getVisitorData().catch(() => {});
  globalTopTracks(20).catch(() => {});
}).catch((e) => console.error('[yt] init failed:', e.message));
// Warm the visible home data. Playlist pages are loaded on demand so
// background requests cannot crowd out the first song or video.
(async () => {
  await warmAppleCatalog().catch(() => {});
  await homeCache.resolve('home:v3', buildHome).catch(() => {});

  for (const route of ['/api/charts', '/api/genres']) {
    try {
      await app.fetch(new Request(`http://localhost${route}`));
    } catch {}
  }
})().catch(() => {});
