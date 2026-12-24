export const TYPE_WORDS = new Set([
  'song',
  'video',
  'episode',
  'single',
  'album',
  'ep',
  'playlist',
  'artist',
  'podcast',
  'profile',
]);

export const normKey = (s = '') =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();

export function stripTags(s = '') {
  return String(s || '')
    .replace(/&#(x[\da-f]+|\d+);/gi, (raw, num) => {
      const n = Number(num.replace(/^x/i,'0x'));
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : raw;
    })
    .replace(/&apos;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

const COMP_ALBUM_RE =
  /\b(?:best\s+of|greatest\s+hits|essentials|anthology|top\s+hits|super\s*hits|evergreen|golden\s+hits|non[\s-]*stop|jukebox|collection)\b/i;

export const isCompilationAlbum = (album = '') => !!album && COMP_ALBUM_RE.test(album);

export const isYtStill = (url = '') => /(?:^|\/\/)(?:(?:i\d*\.)?ytimg\.com|img\.youtube\.com)\//i.test(url || '');

export function isNotArtist(part) {
  if (!part || typeof part !== 'string') return true;
  const s = part.trim();
  if (!s) return true;
  if (TYPE_WORDS.has(s.toLowerCase())) return true;
  if (/\b\d{1,2}(?::\d{2}){1,2}\b/.test(s)) return true;
  if (/\b(?:plays?|views?|listeners?|subscribers?|streams?|monthly|audience|crore|cr|lakh)\b/i.test(s))
    return true;
  if (/^[\d.,\s]+[kmb]?$/i.test(s)) return true;
  if (/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2},?\s*\d{4}$/i.test(s)) return true;
  if (/^\d{4}$/.test(s)) return true;
  if (/^[•·|,&/–—\s\-:]+$/.test(s)) return true;
  return false;
}

export function splitArtists(raw) {
  const groups = [];
  return String(raw || '')
    .replace(
      /(?:Simon & Garfunkel|Above & Beyond|Vishal & Shekhar|Salim-Sulaiman|Ajay-Atul|Sachin-Jigar|Meet Bros|Hall & Oates|Brooks & Dunn|Earth, Wind & Fire|Florence & The Machine)/gi,
      (name) => '§' + (groups.push(name) - 1) + '§',
    )
    .split(/\s*(?:,|&|;|\b(?:featuring|feat|ft|with)\b\.?|×|•|\s+x\s+)\s*/i)
    .map((name) => name.replace(/§(\d+)§/g, (m, n) => groups[n] || m).trim())
    .filter(Boolean);
}

/** Interpret numeric values as seconds. Millisecond fields are converted at their source. */
export function parseDuration(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  if (typeof value !== 'string') return 0;
  const text = value.trim();
  if (!/^\d+(?::[0-5]\d){0,2}(?:\.\d+)?$/.test(text)) return 0;
  const seconds = text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  return Number.isFinite(seconds) ? seconds : 0;
}

export function parseExplicit(value: unknown): boolean | undefined {
  switch (String(value ?? '').trim().toLowerCase()) {
    case 'explicit': case 'true': case '1': return true;
    case 'notexplicit': case 'cleaned': case 'clean': case 'false': case '0': return false;
    default: return undefined;
  }
}

export function normalizeTrack(t) {
  const seen = new Set();
  const credits = t.artistCredits ?? (t.artists || []).map((name, i) => ({ name, id: t.artistIds?.[i] }));
  const artistCredits = credits
    .flatMap(({ name, id, kind, roles }) => {
      if (kind === 'album' || /^(MPREb|OLAK)/.test(id) || typeof name !== 'string' || !name.trim()) return [];
      const parts = id || t.artistCredits ? [stripTags(name)] : splitArtists(stripTags(name.split('\u2022')[0]));
      return parts.map((name, i) => ({ name, id: i || !id ? null : String(id), ...(Array.isArray(roles) ? {roles:roles.filter(r => typeof r === 'string')} : {}) }));
    })
    .filter(({ name }) => !seen.has(normKey(name)) && seen.add(normKey(name)));
  const title = stripTags(t.album?.title || (typeof t.album === 'string' ? t.album : ''));
  const album = title ? { title, id: t.album?.id || t.albumId || null } : null;
  const duration = parseDuration(t.durationSec) || parseDuration(t.duration) ||
    parseDuration(t.durationMs ?? t.durationInMillis ?? t.trackTimeMillis) / 1000;
  return {
    ...t,
    title: stripTags(t.title),
    artistCredits,
    artists: artistCredits.map((c) => c.name),
    artistIds: artistCredits.map((c) => c.id),
    album,
    albumId: album?.id ?? null,
    duration,
    durationSec: duration,
    explicit: parseExplicit(t.explicit),
    isrc: t.isrc || null,
    appleMusicId: t.appleMusicId || null,
    spotifyId: t.spotifyId || null,
    trackNumber: t.trackNumber ?? null,
    discNumber: t.discNumber ?? null,
    playCount: t.playCount ?? null,
    releaseYear: t.releaseYear || t.year || null,
    genre: t.genre || null,
    mvVideoId: t.mvVideoId || null,
  };
}
