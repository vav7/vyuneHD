// Rank each page locally and resolve the resulting rows as one batch.
import { resolveTracks } from "./recordings.ts";

import { stripFilmPackaging } from './match.ts';
import { parseSearchIntent, safeSearchMetadata, searchKey as normalize, versionMarkers, type SearchIntent } from './search-intent.ts';
const edits = [
  /\b(?:slowed|slow reverb|reverb|sped up|speed up|nightcore|8d audio|bass boosted|pitch shifted)\b/,
  /\b(?:mash ?up|remix|bootleg|rework|radio edit|extended mix)\b/,
  /\b(?:karaoke|instrumental|backing track|minus one)\b/,
  /\b(?:acoustic|unplugged|live at|live from|live version)\b/,
  /\b(?:cover by|piano cover|guitar cover|tribute to|originally performed by)\b/,
  /\b(?:lo fi|lofi|chill mix)\b/,
  /\b(?:reaction|tutorial|how to play|hours? loop)\b/,
];

function relevance(row, query, tokens) {
  const item = row.track || row.item;
  const title = normalize(item.title);
  const artist = normalize(row.track ? item.artists?.join(" ") : item.subtitle);
  const full = title + " " + artist;
  const exact =
    query === title ||
    query === full.trim() ||
    query === (artist + " " + title).trim();
  const intent = query;
  if (!safeSearchMetadata(parseSearchIntent(query), title, artist, item.album?.title ?? item.album)) return null;
  const words = new Set(full.split(" "));
  let score = (70 * tokens.filter((t) => words.has(t)).length) / tokens.length;
  if (exact) score += 55;
  else if (title.startsWith(query + " ")) score += 12;
  if (row.kind === "top" || row.top) score += 15;
  if (row.item?.kind === "artist" && /^profile\b/.test(artist)) score -= 26;
  if (row.item?.kind === "playlist" && !/\bplaylist\b/.test(intent))
    score -= 22;
  if (row.track) {
    if (artist === query) score += 10;
    if (item.artistIds?.some(Boolean)) score += 8;
    if (item.albumId) score += 7;
    if (item.thumb) score += 2;
    if (
      item.isUpload &&
      !/\b(?:official (?:audio|video|music video)|vevo)\b/.test(full) &&
      !/vevo$/i.test(item.channel || "")
    )
      score -= 12;
  }
  if (!exact && row.item?.kind !== "artist") {
    for (const marker of edits)
      if (marker.test(title) && !marker.test(intent)) score -= 50;
    if (/\b(?:cover|covers)\b/.test(title) && !/\bcovers?\b/.test(intent))
      score -= 25;
    if (
      /\b(?:live|edit)\s*[\])]\s*$/i.test(item.title) &&
      !/\b(?:live|edit)\b/.test(intent)
    )
      score -= 30;
  }
  return score;
}

// A different explicit flag, artist credit, version tag or runtime can be a distinct release.
// Keep the first page stable when loading more results.
export function mergeSearchPages(pages, query = "") {
  const q = normalize(query);
  const tokens = [...new Set(q.split(" ").filter(Boolean))];
  const ranked = [];
  const creditedToQuery = row => row.track?.artists?.some(name => normalize(name) === q);
  // Require corroborating credits before treating an ambiguous title as an artist search.
  const artistQuery = q && pages[0]?.filter(creditedToQuery).length >= 3;
  for (const rows of pages) {
    if (!rows?.length) continue;
    const scored = [];
    for (const row of rows) {
      const score = tokens.length ? relevance(row, q, tokens) : 0;
      if (score === null) continue;
      const credited = artistQuery && creditedToQuery(row);
      if (artistQuery && row.track && !credited && normalize(row.track.title) === q) continue;
      scored.push({ row, score: score + (credited ? 62 : 0) });
    }
    // Keep promoted results and the provider's shelf sequence in their original slots.
    const kind = row => row.top || row.kind === 'top' ? 'top' :
      row.item?.kind || (row.track?.isVideo ? 'video' : 'song');
    for (let start=0;start<scored.length;) {
      const type=kind(scored[start].row);
      let end=start+1;
      while(end<scored.length && kind(scored[end].row)===type) end++;
      const group=scored.slice(start,end).map((entry,i)=>({...entry,score:entry.score-i*8}));
      if(type!=='top') group.sort((a,b)=>b.score-a.score);
      ranked.push(...group.map(entry=>entry.row));
      start=end;
    }
  }

  // Preserve first-page placement and intentional video selections. Only the
  // recording resolver may establish equivalence between different track IDs.
  const tracks = resolveTracks(ranked.flatMap(row => row.track ? [row.track] : []));
  const seen = new Set<string>();
  const result = [];
  let index = 0;
  for (const row of ranked) {
    const track = row.track && tracks[index++];
    const key = !track ? row.item.kind + ":" + row.item.id
      : track.isVideo ? "video:" + track.source + ":" + track.id
      : "track:" + (track.recordingId || track.source + ":" + track.id);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(track ? {...row, track} : row);
  }
  return result;
}

// Keep alternate recordings available in their own sections without using every top slot.
export function topMatches(rows) {
  const lead = rows[0]?.track;
  const primary = lead?.artists?.[0];
  const artist =
    primary &&
    rows.find(
      (row) =>
        row.item?.kind === "artist" &&
        (lead.artistIds?.[0] ? row.item.id === lead.artistIds[0] : normalize(row.item.title) === normalize(primary)),
    );
  const album =
    lead?.albumId && rows.find((row) => row.item?.kind === "album" && row.item.id === lead.albumId);
  const seen = new Set();
  const top = [];
  for (const row of [rows[0], artist, album, ...rows]) {
    if (!row) continue;
    const item = row.track || row.item;
    const key =
      (row.item?.kind || "song") + ":" + (normalize(item.title) || item.id);
    if (seen.has(key)) continue;
    seen.add(key);
    top.push(row);
    if (top.length === 6) break;
  }
  return top;
}


type CatalogRow = {
  kind: 'track' | 'browse';
  track?: any;
  item?: any;
  top?: boolean;
  section?: 'versions' | 'related' | 'lyrics';
  correction?: string;
};

const albumOf = (track: any) => track.album?.title ?? track.album ?? '';
const phrase = (text: string, part: string) => (' ' + text + ' ').includes(' ' + part + ' ');

// One adjacent transposition is a discovery hint, never a recording alias.
function transposed(a: string, b: string) {
  if (a.length < 5 || a.length !== b.length || a === b) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return a[i] === b[i+1] && a[i+1] === b[i] && a.slice(i+2) === b.slice(i+2);
}

function coverage(intent: SearchIntent, text: string) {
  const words = new Set(text.split(' '));
  const last = intent.tokens.at(-1);
  return intent.tokens.filter(token => words.has(token) ||
    (token === last && [...words].some(word => word.startsWith(token)))).length / intent.tokens.length;
}

function scoreTrack(intent: SearchIntent, track: any, supportingArtists: Set<string>) {
  const { key, versions } = intent;
  const album = albumOf(track);
  const bare = stripFilmPackaging(track.title);
  const title = normalize(bare);
  const artists = track.artists.map(normalize);
  const tags = versionMarkers(track.title, track.edition, album);
  const explicitness = track.explicit === true ? 'explicit' : track.explicit === false ? 'clean' : '';
  const requested = [...versions].every(marker => tags.has(marker) || explicitness === marker);
  const alternative = !requested || [...tags].some(marker => !versions.has(marker));
  const full = normalize([track.title, ...artists, album, track.edition, explicitness].join(' '));
  const ratio = coverage(intent, full);
  const correction = transposed(key, title) && track.artistIds?.some(Boolean) &&
    (bare !== track.title || /soundtrack/i.test(album)) ? bare : undefined;
  const row: CatalogRow = { kind: 'track', track };
  if (correction) row.correction = correction;
  if (ratio < 0.5 && !correction && !track.lyricMatch) return null;
  if (track.lyricMatch && ratio < 1) row.section = 'lyrics';
  else if (correction || ratio < 1 && !versions.size) row.section = 'related';
  else if (alternative) row.section = 'versions';
  else if (ratio < 1) row.section = 'related';

  let score = ratio * 100;
  if (title === key) score += 100;
  else if (phrase(key, title)) score += 75;
  else if (title.startsWith(key)) score += 55;
  else if (title.includes(key)) score += 30;
  if (artists.includes(key)) score += 65;
  else if (artists.some((name: string) => phrase(key, name))) score += 35;
  // An eponymous EP or single adds no evidence to an exact title.
  // A credited film release helps distinguish competing exact titles.
  if (title === key && bare !== track.title && track.artistIds?.some(Boolean)) score += artists.length > 1 ? 12 : 6;
  if (title !== key && album && phrase(key, normalize(album))) score += 15;
  if (requested && versions.size) score += 70;
  if (correction) score += 70;
  // Equally named songs by other performers often appear above the original.
  // Prefer a studio row whose artist also appears on a matching edition.
  if (title === key && track.artistIds?.some((id: string) => supportingArtists.has(id))) score += 10;
  const popularity = Number(track.rank) || 0;
  return { row, score, popularity };
}

// Group only the rendered cards. Never move a photo or browse id from one
// same-name artist to another. Count each release once per provider credit.
function creditedArtists(intent: SearchIntent, artists: any[], albums: any[], tracks: any[], lead: any) {
  const credits = new Map<string, Set<string>>();
  const cards = new Map<string, any>();
  for (const card of artists) cards.set(card.id, card);
  function add(id: string, title: string, release: string) {
    if (!id || !title) return;
    const card = cards.get(id);
    if (card && normalize(card.title) !== normalize(title)) return;
    if (!card) cards.set(id, { kind: 'artist', id, title });
    if (!credits.has(id)) credits.set(id, new Set());
    credits.get(id)!.add(release);
  }
  for (const track of tracks) track.artists.forEach((name: string, i: number) =>
    add(track.artistIds?.[i], name, track.albumId || track.id));
  for (const album of albums) add(album.artistId, album.subtitle, album.id);
  const groups = new Map<string, any[]>();
  for (const card of cards.values()) {
    const name = normalize(card.title);
    if (!name) continue;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(card);
  }
  const leadIds: string[] = lead?.artistIds || [];
  const strength = (card: any) => credits.get(card.id)?.size || 0;
  const result = [];
  for (const [name, group] of groups) {
    group.sort((a,b) => strength(b) - strength(a) ||
      Number(leadIds.includes(b.id)) - Number(leadIds.includes(a.id)) ||
      (b.fans || 0) - (a.fans || 0) || a.id.localeCompare(b.id));
    const card = group[0];
    if (!strength(card) && (group.length > 1 || lead && name === normalize(lead.title))) continue;
    if (!leadIds.includes(card.id) && coverage(intent, name) < 1) continue;
    result.push(card);
  }
  const order = (card: any) => normalize(card.title) === intent.key ? -1 :
    leadIds.includes(card.id) ? leadIds.indexOf(card.id) : Infinity;
  return result.sort((a,b) => order(a) - order(b));
}

export function rankCatalog(query: string, tracks: any[], artists: any[], albums: any[]): CatalogRow[] {
  const intent = parseSearchIntent(query);
  if (!intent.key) return [];
  const safeCard = (card: any) => card?.id && card.title && safeSearchMetadata(intent, card.title, card.subtitle);
  const safeTrack = (t: any) => t?.title && t.artists?.length &&
    safeSearchMetadata(intent, t.title, t.edition, ...t.artists, albumOf(t));
  const native = tracks.filter(safeTrack);
  const releases = albums.filter(safeCard);
  const sections = [undefined, 'versions', 'related', 'lyrics'];
  const resolved = resolveTracks(native, { dedupe: true }).filter(safeTrack);
  const supportingArtists = new Set<string>();
  for (const t of resolved) {
    if (phrase(normalize(t.title), intent.key) && versionMarkers(t.title, t.edition, albumOf(t)).size)
      for (const id of t.artistIds || []) if (id) supportingArtists.add(id);
  }
  const songs = resolved
    .map(t => scoreTrack(intent, t, supportingArtists)).filter(t => t !== null)
    .sort((a,b) => sections.indexOf(a.row.section) - sections.indexOf(b.row.section) ||
      b.score - a.score || b.popularity - a.popularity)
    .map(entry => entry.row);
  const lead = songs[0]?.track;
  const people = creditedArtists(intent, artists.filter(safeCard), releases, native, lead);
  const rows: CatalogRow[] = [];
  const exact = people.find(card => normalize(card.title) === intent.key);
  if (exact) rows.push({ kind: 'browse', item: exact, top: true });
  rows.push(...songs.filter(row => !row.section));
  for (const item of people) if (item !== exact) rows.push({ kind: 'browse', item });
  const seen = new Set<string>();
  const album = lead && albumOf(lead);
  if (album && lead.albumId && !releases.some(r => r.id === lead.albumId))
    releases.unshift({ kind: 'album', id: lead.albumId, title: album, subtitle: lead.artists[0], thumb: lead.thumb });
  for (const item of releases) {
    const key = normalize(item.title) + '|' + normalize(item.subtitle);
    if (seen.has(key) || seen.has(item.id)) continue;
    if (item.id !== lead?.albumId && coverage(intent, normalize(item.title + ' ' + (item.subtitle || ''))) < 1) continue;
    seen.add(key);
    seen.add(item.id);
    rows.push({ kind: 'browse', item });
  }
  rows.push(...songs.filter(row => row.section));
  return rows;
}
