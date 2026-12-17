// Pure ranking shared by the API and paginated search UI. No network calls or provider state.
const normalize = (s) =>
  String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
const packaging =
  /\s*[(\[](?:official\s+)?(?:audio|music video|lyric video|lyrics|visualizer|official video)[)\]]\s*$/i;
const synthetic =
  /\b(?:a ?i (?:generated|voice|singing|cover|version|remake|remix|vocals?|song|clone|music)|cover (?:by )?a ?i|voice clone|suno ai|udio ai)\b/;
const spam =
  /\b(?:free mp3 download|download free mp3|subscribe to my channel|link in (?:bio|description)|telegram me|buy (?:views|subscribers))\b/;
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
  const inspect = row.item?.kind === "artist" ? title : title + " | " + artist;
  if (!exact && spam.test(inspect) && !spam.test(intent)) return null;
  if (
    !exact &&
    synthetic.test(inspect) &&
    !/\b(?:ai|a i|suno|udio|voice clone)\b/.test(intent)
  )
    return null;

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
  const ids = new Set();
  const recordings = new Map();
  const result = [];
  const creditedToQuery = row => row.track?.artists?.some(name => normalize(name) === q);
  // Require corroborating credits before treating an ambiguous title as an artist search.
  const artistQuery = q && pages[0]?.filter(creditedToQuery).length >= 3;
  for (const rows of pages) {
    const scored = [];
    for (const row of rows) {
      const score = tokens.length ? relevance(row, q, tokens) : 0;
      if (score === null) continue;
      const credited = artistQuery && creditedToQuery(row);
      if (artistQuery && row.track && !credited && normalize(row.track.title) === q) continue;
      scored.push({ row, score: score + (credited ? 62 : 0) });
    }
    scored.sort((a, b) => b.score - a.score);
    for (const { row } of scored) {
      const track = row.track;
      const id = track
        ? track.source + ":" + track.id
        : row.item.kind + ":" + row.item.id;
      if (ids.has(id)) continue;
      ids.add(id);
      if (track && !track.isVideo && track.artists?.length) {
        const title = normalize(track.title.replace(packaging, ""));
        const artist = track.artists.map(normalize).join("|");
        if (title && artist) {
          const key = [title, artist, track.explicit === true].join("|");
          const durations = recordings.get(key) || [];
          const seconds = track.duration || 0;
          if (
            durations.some((d) => !d || !seconds || Math.abs(d - seconds) <= 2)
          )
            continue;
          durations.push(seconds);
          recordings.set(key, durations);
        }
      }
      result.push(row);
    }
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
        normalize(row.item.title) === normalize(primary),
    );
  const album =
    lead?.albumId && rows.find((row) => row.item?.id === lead.albumId);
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
