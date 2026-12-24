import {albumTitle} from "@/lib/types";
import { api } from "./api";
import type { Track } from "./types";

const normalize = (name?: string | null) =>
  name
    ?.normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "") || "";
export function artistCredits(track: Track) {
  const credits = track.artistCredits ?? track.artists.map((name, i) => ({name, id: track.artistIds?.[i]}));
  return credits.flatMap(({name, id}, i) => {
    const link = id || track.artistIds?.[i];
    if (/^(MPREb|OLAK)/.test(link || "")) return [];
    const artist = name.split("\u2022")[0].trim();
    return artist ? [{ name: artist, id: link }] : [];
  });
}

export const needsCredits = (t: Track) =>
  !t.albumId || t.artists.some((_, i) => !t.artistIds?.[i]);

function enrich(t: Track, source: Track) {
  return {
    albumId: t.albumId || source.albumId,
    album: t.album || source.album,
    artistIds: t.artists.map((name, i) => {
      const id = t.artistIds?.[i];
      if (id) return id;
      const position =
        source.artists?.findIndex((a) => normalize(a) === normalize(name)) ??
        -1;
      return source.artistIds?.[position] || "";
    }),
  };
}

// Prefer exact watch-page metadata. Search only when the original record lacks usable credits.
export async function lookupCredits(track: Track, signal: AbortSignal) {
  let result = track;
  if (track.source === "yt") {
    const response = await fetch(
      "/api/track?id=" + encodeURIComponent(track.id),
      { signal },
    ).catch(() => null);
    if (response?.ok) {
      const card: Track = await response.json();
      if (card.id === track.id) result = { ...track, ...enrich(track, card) };
    }
  }
  if (needsCredits(result) && track.artists[0] && !signal.aborted) {
    const page = await api
      .searchPage(track.title + " " + track.artists[0], "songs", signal)
      .catch(() => null);
    const hit = page?.rows
      .flatMap((row) => (row.kind === "browse" ? [] : [row.track]))
      .find(
        (t) =>
          (!track.recordingId || (t.recordingId === track.recordingId && t.status !== 'conflict' && track.status !== 'conflict')) &&
          normalize(t.title) === normalize(track.title) &&
          normalize(t.artists[0]) === normalize(track.artists[0]) &&
          (!track.duration ||
            !t.duration ||
            Math.abs(track.duration - t.duration) <= 3) &&
          (!result.album || normalize(albumTitle(t)) === normalize(albumTitle(result))),
      );
    if (hit) result = { ...result, ...enrich(result, hit) };
  }
  return {
    albumId: result.albumId,
    album: result.album,
    artistIds: result.artistIds,
  };
}

export function splitArtists(raw: string) {
  const groups: string[] = [];
  return String(raw || '').split('\u2022')[0]
    .replace(
      /(?:Simon & Garfunkel|Above & Beyond|Vishal & Shekhar|Salim-Sulaiman|Ajay-Atul|Sachin-Jigar|Meet Bros|Hall & Oates|Brooks & Dunn|Earth, Wind & Fire|Florence & The Machine)/gi,
      (name) => '§' + (groups.push(name) - 1) + '§',
    )
    .split(/\s*(?:,|&|;|\b(?:featuring|feat|ft|with)\b\.?|×|•|\s+x\s+)\s*/i)
    .map((name) => name.replace(/§(\d+)§/g, (m, n) => groups[n] || m).trim())
    .filter(Boolean);
}
