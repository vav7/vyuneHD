import { getYT, mapCard, mapTrack } from "./yt.js";

export function musicShelves(sections = []) {
  const rows = [];
  for (const section of sections) {
    const title = section.header?.title?.toString()?.trim();
    if (!title || !Array.isArray(section.contents)) continue;
    const seen = new Set();
    const items = [];
    for (const source of section.contents) {
      const kind = source.item_type;
      if (!["artist", "album", "playlist", "song", "video"].includes(kind))
        continue;
      const item = {
        ...source,
        thumbnails: source.thumbnails ?? source.thumbnail,
      };
      const result =
        kind === "song" || kind === "video"
          ? mapTrack(item)
          : mapCard({ ...item, kind });
      if (!result?.title || !result.id || seen.has(result.id)) continue;
      seen.add(result.id);
      items.push(result);
    }
    if (items.length) rows.push({ title, items });
  }
  return rows;
}

export async function discovery(mood) {
  const session = await getYT();
  const home = await session.music.getHomeFeed();
  const filters = home.filters.filter((f) => f !== "Podcasts");
  if (mood && !filters.includes(mood)) return null;
  const feed = mood ? await home.applyFilter(mood) : home;
  const rows = musicShelves(feed.sections);
  return rows.length ? { filters, rows } : null;
}
