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
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();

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

export function normalizeTrack(t) {
  const seen = new Set();
  const credits = t.artistCredits ?? t.artists.map((name, i) => ({ name, id: t.artistIds?.[i] }));
  const artistCredits = credits
    .flatMap(({ name, id }) => {
      if (/^(MPREb|OLAK)/.test(id)) return [];
      const album = normKey(t.album?.title || t.album);
      const parts = splitArtists(name.split('\u2022')[0]).filter(part => normKey(part) !== album);
      return parts.map((name, i) => ({ name, id: i ? null : id || null }));
    })
    .filter(({ name }) => !seen.has(normKey(name)) && seen.add(normKey(name)));
  const title = t.album?.title || t.album;
  const album = title ? { title, id: t.album?.id || t.albumId || null } : null;
  return {
    ...t,
    artistCredits,
    artists: artistCredits.map((c) => c.name),
    artistIds: artistCredits.map((c) => c.id),
    album,
    albumId: album?.id ?? null,
    durationSec: t.duration || 0,
    explicit: !!t.explicit,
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

// Adapt legacy provider records at the API boundary, including cached pages.
export function musicDto(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(musicDto);
  if (
    value.id &&
    value.source &&
    Array.isArray(value.artists) &&
    value.artists.every((a) => typeof a === 'string')
  )
    return normalizeTrack(value);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, musicDto(item)]));
}
