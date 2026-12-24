/** Metadata-only identity lookup. Search hits never authorize a playback alias. */
import { TTLCache, AsyncResolver, safeFetch, sleep } from './cache.ts';
import { catalogCandidate } from './catalog.ts';
import {
  isBlacklisted,
  normalizeIsrc,
  recordingCompatibility,
  recordingEligibility,
  type RecordingEvidence,
} from './match.ts';
import { parseDuration, parseExplicit } from './normalize.ts';

type Query = RecordingEvidence & { recordingId?: string; revision?: number; albumId?: string };
type Candidate = RecordingEvidence & { source: string; artist: string };
const cache = new AsyncResolver(new TTLCache({ max: 2000 }), {
  ttl: 7 * 24 * 3600_000,
  negativeTtl: 30_000,
});

function catalogHits(rows: unknown): Candidate[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(raw => {
    if (!raw || (raw.wrapperType && raw.wrapperType !== 'track')) return [];
    const track = catalogCandidate(raw);
    if (!track?.title || !track.artists?.length) return [];
    const { source, id, title, artistCredits, artists, artistIds, album, edition, isrc, explicit, duration } = track;
    return [{ source, id, title, artistCredits, artists, artistIds, artist: artists.join(', '),
      album, edition, isrc, explicit, duration }];
  });
}

async function itunes(q: Query) {
  const terms = new Set([`${q.artist || ''} ${q.title}`.trim(), q.title]);
  const hits = await Promise.all([...terms].map(async term => {
    const r = await safeFetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=6`, {
      timeout: 4500,
    });
    if (!r?.ok) return [];
    return catalogHits((await r.json().catch(() => null))?.results);
  }));
  return hits.flat();
}

async function deezer(q: Query) {
  const terms = [];
  if (q.artist) terms.push(`artist:"${q.artist}" track:"${q.title}"`);
  terms.push(`${q.artist || ''} ${q.title}`.trim());
  for (const term of terms) {
    const r = await safeFetch(`https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=5`, { timeout: 4500 });
    if (!r?.ok) continue;
    const hits = catalogHits((await r.json().catch(() => null))?.data);
    if (hits.length) return hits;
  }
  return [];
}

const MB_HEADERS = {
  'User-Agent': 'VYUNE/1.0 (music metadata lookup)',
};

/**
 * MusicBrainz (tested & integrated): recording search → lookup with
 * isrcs+releases+artist-credits. Adds an independent ISRC vote, exact
 * release year and proper credited artists. Respects the 1 req/s policy.
 */
async function musicbrainz(q) {
  if (!q.artist) return [];
  try {
    const dur = q.duration ? Math.round(q.duration * 1000) : 0;
    const durFilter = dur ? ` AND dur:[${dur - 20000} TO ${dur + 20000}]` : '';
    const term = encodeURIComponent(`recording:"${q.title}" AND artist:"${q.artist}"${durFilter}`);
    const sr = await safeFetch(`https://musicbrainz.org/ws/2/recording?query=${term}&fmt=json&limit=5`, {
      headers: MB_HEADERS,
      timeout: 4000,
    });
    if (!sr?.ok) return [];
    const sj = await sr.json();
    const recs = (sj.recordings || []).slice(0, 3);
    if (!recs.length) return [];
    await sleep(1100); // MusicBrainz rate limit: 1 request/second
    for (const rec of recs) {
      const lr = await safeFetch(
        `https://musicbrainz.org/ws/2/recording/${rec.id}?inc=isrcs+releases+artist-credits&fmt=json`,
        { headers: MB_HEADERS, timeout: 4000 },
      );
      if (!lr?.ok) continue;
      const lj = await lr.json();
      const rel = (lj.releases || [])[0];
      const codes = [...new Set<string>((lj.isrcs || []).map(normalizeIsrc).filter(Boolean))];
      const isrc = codes.length === 1 ? codes[0] : null;
      if (!isrc && recs.indexOf(rec) < recs.length - 1) {
        await sleep(1100);
        continue; // keep looking for a recording that carries an ISRC
      }
      return [
        {
          source: 'musicbrainz',
          title: lj.title || rec.title || '',
          artist: (lj['artist-credit'] || []).map((a) => a.name).join(', '),
          album: rel?.title || '',
          duration: parseDuration(lj.length) / 1000,
          isrc,
          year: rel?.date ? parseInt(rel.date, 10) || null : null,
        },
      ];
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * BiniLyrics identify ("names the recording first" step): one
 * request answers with the ISRC, the canonical release metadata and the
 * lyric-sheet URL behind it. Duration-sensitive like lrc.red's match.
 */
async function biniIdentify(q) {
  const params = new URLSearchParams({ track: q.title });
  if (q.artist) params.set('artist', q.artist);
  if (q.album) params.set('album', q.album);
  if (q.duration) params.set('duration', String(Math.round(q.duration)));
  const r = await safeFetch(`https://lyrics-api.binimum.org/?${params}`, { timeout: 4500 });
  if (!r?.ok) return [];
  try {
    const j = await r.json();
    return (j.results || [])
      .slice(0, 3)
      .map((h) => ({
        source: 'binilyrics',
        title: h.track_name || '',
        artist: h.artist_name || '',
        album: h.album_name || '',
        duration: parseDuration(h.duration),
        isrc: h.isrc || null,
      }));
  } catch {
    return [];
  }
}

async function lrcRedMatch(q) {
  const params = new URLSearchParams({ track: q.title });
  if (q.artist) params.set('artist', q.artist);
  if (q.duration) params.set('duration', String(Math.round(q.duration)));
  const r = await safeFetch(`https://lrc.red/match.json?${params}`, { timeout: 4500 });
  if (!r?.ok) return [];
  try {
    const j = await r.json();
    return (j.hits || [])
      .slice(0, 3)
      .map((h) => ({
        source: 'lrcred',
        title: h.title || '',
        artist: h.artist || '',
        album: h.album || '',
        duration: parseDuration(h.duration),
        isrc: h.isrc || null,
      }));
  } catch {
    return [];
  }
}

/** Label/channel names carry no artist signal — score those title-only too. */
const LABELISH =
  /(^|\b)(t-?series|zee music|sony music|saregama|vevo|tips official|yrf|dharma|warner music|universal music|beggars|republic records|records|music company|entertainment|films|audio|jukebox|official)(\b|$)/i;

export function isLabelish(artist = '') {
  return LABELISH.test((artist || '').trim());
}

function providerName(source: string) {
  const name = String(source || '').trim().toLowerCase();
  if (name === 'apple') return 'itunes';
  if (name === 'dz') return 'deezer';
  return name;
}

function judge(query: Query, candidate: Candidate) {
  // Preserve the legacy label query, but only with exact runtime corroboration.
  // A real credited performer remains mandatory even on a self-titled album.
  const label = isLabelish(query.artist) && !query.artists?.length && !query.artistCredits?.length;
  if (label && (!query.duration || query.duration !== candidate.duration)) return null;
  const target = label ? { ...query, artist: candidate.artist, artists: candidate.artists } : query;
  const decision = recordingEligibility(candidate, target);
  if (!decision.ok) return null;
  const compatibility = recordingCompatibility(candidate, target);
  // A known explicit cut can make an unknown edit ambiguous. Keep it
  // through tie detection without using it to enrich an unknown edit.
  if (!compatibility.ok && compatibility.reason !== 'uncertain-edit') return null;
  const key = JSON.stringify([candidate.source, candidate.id, candidate.title, candidate.artist,
    candidate.album, candidate.edition, candidate.subtitle, candidate.duration, candidate.isExplicit,
    candidate.isrc, candidate.language, candidate.artistCredits, candidate.artistIds]);
  return { candidate, score: decision.score, key, compatible: compatibility.ok };
}

type Hit = NonNullable<ReturnType<typeof judge>>;

function rankGroups(rows: Hit[], conflicts: Set<string>) {
  // Start with coded observations. A weak row compatible with two incompatible
  // groups cannot provide evidence for either one.
  const byScore = (a: Hit, b: Hit) => b.score - a.score || a.key.localeCompare(b.key);
  rows.sort((a, b) => Number(!!b.candidate.isrc) - Number(!!a.candidate.isrc) || byScore(a, b));
  const codes = new Map<string, Set<string>>();
  const groups: Hit[][] = [];
  for (const hit of rows) {
    const { source, isrc } = hit.candidate;
    if (isrc) {
      if (!codes.has(source)) codes.set(source, new Set());
      codes.get(source).add(isrc);
    }
    const matches = groups.filter(group =>
      group.every(other => recordingCompatibility(hit.candidate, other.candidate).ok));
    if (!matches.length) groups.push([hit]);
    else if (matches.length === 1) matches[0].push(hit);
  }
  return groups.map(group => {
    const best = group.sort(byScore)[0];
    const voters = new Set<string>();
    let code: string | null = null;
    for (const { candidate: row } of group) {
      if (!row.isrc || !row.source || conflicts.has(row.isrc) || codes.get(row.source)?.size !== 1) continue;
      voters.add(row.source);
      code = row.isrc;
    }
    return {
      best,
      code,
      // A lone valid code can be returned but cannot break an unresolved tie.
      votes: voters.size >= 2 ? voters.size : 0,
      sources: [...new Set(group.map(row => row.candidate.source).filter(Boolean))].sort(),
    };
  }).sort((a, b) => b.best.score - a.best.score || b.votes - a.votes);
}

export function selectBestIdentityCandidate(q: Query, rawCandidates: Candidate[]) {
  if (!q?.title || q.intent === 'exactVideo') return null;
  const query = { ...q, artists: q.artists ?? q.artistCredits?.map(c => c.name), duration: parseDuration(q.durationSec) || parseDuration(q.duration) };
  const rows = (rawCandidates || [])
    .filter(c => typeof c?.title === 'string' && c.title.trim() && typeof c.artist === 'string' && c.artist.trim())
    .map(c => ({
      ...c,
      source: providerName(c.source),
      duration: parseDuration(c.durationSec) || parseDuration(c.duration),
      isExplicit: parseExplicit(c.isExplicit ?? c.explicit),
      isrc: normalizeIsrc(c.isrc),
    }));

  // A conflicting version carrying the same code discredits that code even
  // when the version itself is rejected by the query gate.
  const conflicts = new Set<string>();
  const eligible: Hit[] = [];
  for (const row of rows) {
    if (isBlacklisted(row.title, row.artist)) continue;
    const hit = judge(query, row);
    if (!hit) continue;
    if (row.isrc && rows.some(other => other !== row && other.isrc === row.isrc &&
      !recordingCompatibility(row, other).ok)) conflicts.add(row.isrc);
    eligible.push(hit);
  }
  const [winner, next] = rankGroups(eligible, conflicts);
  if (!winner?.best.compatible || (next && winner.best.score === next.best.score && winner.votes === next.votes)) return null;
  const best = winner.best.candidate;
  return {
    isrc: winner.code,
    canonical: {
      title: best.title,
      artist: best.artist,
      album: best.album || query.album || '',
      duration: best.duration || query.duration || 0,
      explicit: best.isExplicit ?? null,
    },
    confidence: (winner.votes || (query.duration && best.duration && !isLabelish(query.artist))) ? 0.97 : 0.9,
    sources: winner.sources,
  };
}

export function identify(input: Query): Promise<ReturnType<typeof selectBestIdentityCandidate>> {
  if (!input?.title || input.intent === 'exactVideo') return Promise.resolve(null);
  const q = { ...input, artist: input.artist || input.artists?.join(', ') || '',
    duration: parseDuration(input.durationSec) || parseDuration(input.duration) };
  // Retain punctuation, edition labels, exact duration, aligned credits,
  // release, edit state and the recording revision through cache lookups.
  const key = 'identity-v2:' + JSON.stringify(q);
  return cache.resolve(key, async () => {
    const queries = isLabelish(q.artist) ? [q, { ...q, artist: '' }] : [q];
    const results = await Promise.all(queries.flatMap(query => [
      itunes(query), deezer(query), lrcRedMatch(query), biniIdentify(query),
    ]));
    const all = results.flat();
    if (!all.length) all.push(...(await musicbrainz(q)));
    return selectBestIdentityCandidate(q, all);
  });
}
