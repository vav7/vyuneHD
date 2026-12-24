/**
 * saavn.ts — Direct High-Performance JioSaavn Engine
 *
 * Direct Akamai edge integration with zero external wrapper dependency:
 *   - Direct API queries via modern web client context (ctx: web6dot0)
 *   - In-process DES-ECB media decryption (key "38346591")
 *   - Instant 320kbps CD-quality Akamai CDN stream URL construction
 *   - Bounded in-memory search, details and decision caches
 *   - Direct aac.saavncdn.com HTTP Range streaming
 */

import CryptoJS from 'crypto-js';
import { safeFetch, TTLCache, withTimeout } from './cache.ts';
import { isNotArtist, parseDuration, parseExplicit, stripTags } from './normalize.ts';
import {
  artistNames,
  extractRequiredFeatures,
  queries as matchQueries,
  rankEligibleRecordings,
  recordingEligibility,
  searchableTitle,
  type RecordingEvidence,
} from './match.ts';

const API = 'https://www.jiosaavn.com/api.php';

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'explicit_content=1',
};

/* ---------------- DES Decryption & Stream Construction ---------------- */

const DES_KEY = CryptoJS.enc.Utf8.parse('38346591');

export function decryptMediaUrl(encrypted) {
  if (!encrypted) return null;
  try {
    const dec = CryptoJS.DES.decrypt(encrypted, DES_KEY, {
      mode: CryptoJS.mode.ECB,
      padding: CryptoJS.pad.NoPadding,
    }).toString(CryptoJS.enc.Utf8);
    return dec.replace(/[\x00-\x1f]+$/g, '').trim() || null;
  } catch {
    return null;
  }
}

export function buildStreams(decryptedUrl, has320 = true) {
  if (!decryptedUrl) return [];
  const re = /_(48|96|160|320)\.(mp4|aac|mp3)(?=[?#]|$)/i;
  const m = re.exec(decryptedUrl);
  if (!m) {
    return [{ kbps: 96, url: decryptedUrl }];
  }
  const ext = m[2];
  const base = decryptedUrl.slice(0, m.index);
  const tail = decryptedUrl.slice(m.index + m[0].length);

  const streams = [];
  if (has320) {
    streams.push({ kbps: 320, url: `${base}_320.${ext}${tail}` });
  }
  streams.push({ kbps: 160, url: `${base}_160.${ext}${tail}` });
  streams.push({ kbps: 96, url: `${base}_96.${ext}${tail}` });
  streams.push({ kbps: 48, url: `${base}_48.${ext}${tail}` });
  streams.push({ kbps: 12, url: `${base}_12.${ext}${tail}` });
  return streams;
}

/* ---------------- Helpers & Mapping ---------------- */

function upscaledImage(img) {
  if (!img) return null;
  return String(img)
    .replace(/^http:\/\//i, 'https://')
    .replace(/[-_](?:50x50|150x150|500x500)(\.\w+)?$/, '-500x500.jpg');
}

interface SaavnCredit {
  id: string | null;
  name: string;
  role: string;
}

function credits(rows: unknown, role: string): SaavnCredit[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    const name = stripTags(row?.name);
    if (!name || isNotArtist(name)) return [];
    return [{ name, id: row.id ? String(row.id) : null, role: String(row.role || role) }];
  });
}

export function mapSaavnTrack(t) {
  if (!t?.id) return null;
  const mi = t.more_info || {};
  const subtitle = stripTags(t.subtitle);
  const primary = credits(mi.artistMap?.primary_artists, 'primary');
  if (!primary.length) {
    const names = stripTags(mi.primary_artists || subtitle.split(' - ')[0]);
    for (const part of names.split(',')) {
      const name = part.trim();
      if (name && !isNotArtist(name)) primary.push({ name, id: null, role: 'primary' });
    }
  }
  // Secondary roles can contradict the primary credits. Retain them for
  // reconciliation, never turn a composer or a secondary role into a lead.
  const saavnCredits = [
    ...primary,
    ...credits(mi.artistMap?.featured_artists, 'featured'),
    ...credits(mi.artistMap?.artists, 'artist'),
  ];

  const has320 = mi['320kbps'] === 'true' || mi['320kbps'] === true || mi['320kbps'] === 1;
  const encrypted = mi.encrypted_media_url || null;
  const decrypted = decryptMediaUrl(encrypted);
  const streams = buildStreams(decrypted, has320);

  return {
    id: String(t.id),
    source: 'saavn',
    title: stripTags(t.title || t.name || ''),
    subtitle,
    edition: stripTags(mi.edition || t.edition || mi.version || t.version),
    artists: primary.map(a => a.name),
    artistCredits: primary.map(({ name, id }) => ({ name, id })),
    artistIds: primary.map(a => a.id),
    saavnCredits,
    album: stripTags(mi.album || (typeof t.album === 'string' ? t.album : t.album?.name || '')) || null,
    albumId: mi.albumid || mi.album_id || t.album?.id || null,
    duration: parseDuration(mi.duration) || parseDuration(t.duration),
    isrc: mi.isrc || t.isrc || null,
    thumb: upscaledImage(t.image),
    explicit: parseExplicit(t.explicit_content) ?? parseExplicit(mi.explicit_content),
    year: t.year ? parseInt(t.year, 10) || null : null,
    playCount: parseInt(t.play_count || mi.play_count || '0', 10) || 0,
    language: t.language || mi.language || null,
    lyrics: typeof t.lyrics === 'string' ? t.lyrics : null,
    has320,
    encrypted,
    decrypted,
    streams,
    streamUrl: streams[0]?.url || decrypted || null,
    bitrate: streams[0]?.kbps ? streams[0].kbps * 1000 : 320000,
  };
}

type SaavnTrack = NonNullable<ReturnType<typeof mapSaavnTrack>>;
const limits = { max: 800, ttl: 3600_000 };
const searchCache = new TTLCache<SaavnTrack[]>(limits);
const detailsCache = new TTLCache<SaavnTrack>(limits);
const matchCache = new TTLCache<SaavnTrack>(limits);

// Keep media credentials inside the resolver. Search rows can be persisted
// and selecting one must always go through validated details.
export async function saavnSearch(query: string, limit = 15) {
  const rows = await searchSaavnMedia(query, limit);
  return rows.map(({ id, source, title, subtitle, edition, artists, artistCredits, artistIds, saavnCredits,
    album, albumId, duration, isrc, thumb, explicit, year, playCount, language, has320 }) => ({
    id, source, title, subtitle, edition, artists, artistCredits, artistIds, saavnCredits,
    album, albumId, duration, isrc, thumb, explicit, year, playCount, language, has320,
  }));
}

async function searchSaavnMedia(query: string, limit: number, deadline = Date.now() + 4500): Promise<SaavnTrack[]> {
  const q = String(query || '').trim();
  if (!q || Date.now() >= deadline) return [];

  const cacheKey = JSON.stringify([q.toLowerCase(), limit]);
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams({
    __call: 'search.getResults',
    _format: 'json',
    _marker: '0',
    api_version: '4',
    ctx: 'web6dot0',
    p: '1',
    n: String(limit),
    q,
  });

  try {
    const signal = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    const res = await safeFetch(`${API}?${params}`, { headers: HEADERS, signal });
    if (!res?.ok) return [];
    const j = await res.json();
    if (!Array.isArray(j?.results) || Date.now() >= deadline) return [];
    const rows = new Map<string, SaavnTrack>();
    for (const raw of j.results) {
      const row = mapSaavnTrack(raw);
      if (row?.title && !rows.has(row.id)) rows.set(row.id, row);
    }
    return rows.size ? searchCache.set(cacheKey, [...rows.values()]) : [];
  } catch {
    return [];
  }
}

export async function saavnDetails(saavnId: string, deadline = Date.now() + 4500) {
  if (!saavnId || Date.now() >= deadline) return null;
  const id = String(saavnId).trim();

  const cached = detailsCache.get(id);
  if (cached) return cached;

  const params = new URLSearchParams({
    __call: 'song.getDetails',
    pids: id,
    _format: 'json',
    _marker: '0',
    api_version: '4',
    ctx: 'web6dot0',
  });

  try {
    const signal = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    const res = await safeFetch(`${API}?${params}`, { headers: HEADERS, signal });
    if (!res || !res.ok) return null;
    const j = await res.json();
    if (Date.now() >= deadline) return null;
    const rows = Array.isArray(j?.songs) ? j.songs : [j?.[id], j];
    const raw = rows.find(row => row?.id != null && String(row.id) === id);
    const mapped = mapSaavnTrack(raw);
    return mapped?.title ? detailsCache.set(id, mapped) : null;
  } catch {
    return null;
  }
}

/**
 * Select the highest CDN rendition without losing URL parameters.
 */
export function selectBestSaavnStream(decryptedUrl, supports320 = true) {
  if (!decryptedUrl) return { url: decryptedUrl, kbps: null };
  const re = /_(48|96|160|320)\.(mp4|aac|mp3)(?=[?#]|$)/i;
  const m = re.exec(decryptedUrl);
  if (!m) return { url: decryptedUrl, kbps: null };
  const offered = parseInt(m[1], 10);
  if (!supports320) return { url: decryptedUrl, kbps: offered };
  return {
    url: decryptedUrl.slice(0, m.index) + `_320.${m[2]}` + decryptedUrl.slice(m.index + m[0].length),
    kbps: 320,
  };
}

/**
 * Instant stream URL resolver for a JioSaavn track (instant ~0ms if streams present)
 * @param {object} track
 */
export async function saavnStreamUrl(track) {
  if (!track) return null;
  let t = track;
  if (!t.encrypted && !t.streamUrl && !t.streams?.[0]?.url && t.id) {
    t = await saavnDetails(t.id);
    if (!t || !recordingEligibility(t, track).ok) return null;
  }

  if (t.streamUrl) {
    return { url: t.streamUrl, bitrate: t.bitrate || 320000 };
  }
  if (t.streams?.length > 0 && t.streams[0]?.url) {
    return { url: t.streams[0].url, bitrate: t.streams[0].kbps ? t.streams[0].kbps * 1000 : 320000 };
  }

  const decrypted = t.decrypted || decryptMediaUrl(t.encrypted);
  if (!decrypted || !/^https?:\/\//.test(decrypted)) return null;

  const chosen = selectBestSaavnStream(decrypted, t.has320 !== false);
  return { url: chosen.url || decrypted, bitrate: chosen.kbps ? chosen.kbps * 1000 : 320000 };
}

/* ---------------- High-Precision Matching Engine ---------------- */

interface SaavnMatchOptions {
  canonArtist?: string;
  canonTitle?: string;
  featArtist?: string;
  album?: string;
  duration?: number;
  explicit?: boolean | null;
  isVideo?: boolean;
  language?: string;
  isrc?: string;
  edition?: string;
  subtitle?: string;
  /** Absolute deadline shared with the audio resolver. */
  deadline?: number;
}

export async function findSaavnMatch(title: string, artist: string, extra: SaavnMatchOptions = {}) {
  const cleanT = String(title || '').trim();
  const cleanA = String(artist || extra.canonArtist || '').trim();
  const deadline = extra.deadline ?? Date.now() + 2200;
  if (!cleanT || !cleanA || Date.now() >= deadline) return null;

  const target: RecordingEvidence = {
    title: cleanT,
    artist: cleanA,
    durationSec: extra.duration > 0 ? extra.duration : null,
    album: extra.album || null,
    isExplicit: extra.explicit ?? null,
    isVideo: !!extra.isVideo,
    language: extra.language,
    isrc: extra.isrc,
    edition: extra.edition,
    subtitle: extra.subtitle,
    requiredArtists: [
      ...extractRequiredFeatures(cleanT),
      ...(extra.featArtist ? extractRequiredFeatures(`feat. ${extra.featArtist}`) : []),
    ],
  };
  const key = JSON.stringify(['saavn-v2', target, extra.canonTitle]);
  const cached = matchCache.get(key);
  if (cached) return cached;

  // Simplify only retrieval queries. A pipe suffix, a version or a film
  // in the raw request remains part of the eligibility decision.
  const queryTitle = cleanT.replace(/\s*\|\s*/g, ' | ');
  const baseQueries = matchQueries({ ...target, title: queryTitle });
  if (queryTitle.includes('|')) baseQueries.push(queryTitle.split('|')[0].trim());
  if (extra.canonTitle && extra.canonTitle !== cleanT) {
    baseQueries.push(...matchQueries({ ...target, title: extra.canonTitle }));
  }
  const names = artistNames(cleanA).map(n => n.join(' ')).filter(Boolean);
  const core = searchableTitle(queryTitle, cleanA);
  const queries = [...new Set([
    names.length > 1 && `${core} ${names.join(' ')}`,
    baseQueries[0],
    names.length > 1 && `${core} ${names[1]}`,
    ...baseQueries.slice(1),
  ].filter(Boolean))].slice(0, 5);

  // Pool in query order, regardless of response order. An incomplete
  // batch may serve this request but cannot pin a decision for the next.
  const batches = await Promise.all(queries.map(query =>
    withTimeout(searchSaavnMedia(query, 10, deadline), Math.max(1, deadline - Date.now()), []),
  ));
  const rows = new Map<string, SaavnTrack>();
  for (const batch of batches) {
    for (const row of batch) if (!rows.has(row.id)) rows.set(row.id, row);
  }
  const match = evaluateSaavnCandidates([...rows.values()], target);
  if (match && batches.every(batch => batch.length)) matchCache.set(key, match);
  return match;
}

export function evaluateSaavnCandidates<T extends RecordingEvidence & {
  encrypted?: string;
  streams?: unknown[];
  streamUrl?: string;
}>(results: T[], target: RecordingEvidence): T | null {
  const playable = results.filter(t => t?.id && (t.encrypted || t.streams?.length || t.streamUrl));
  return rankEligibleRecordings(playable, target)[0] ?? null;
}
