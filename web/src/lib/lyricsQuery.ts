import { exactCaptions } from "./types";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import type { Track } from "./types";

export function lyricsQuery(track: Track, source = "") {
  if (exactCaptions(track)) source = "yt";
  return queryOptions<Awaited<ReturnType<typeof api.lyrics>>>({
    placeholderData: (old, prev) =>
      prev?.queryKey[3] === track.id &&
      prev.queryKey[2] === track.source &&
      prev.queryKey[5] === exactCaptions(track)
        ? keepPreviousData(old)
        : undefined,
    queryKey: [
      "waterfall-v3",
      source,
      track.source,
      track.id,
      track.duration,
      exactCaptions(track),
      track.isrc,
      track.title,
      track.artists.join(", "),
      track.album,
    ],
    queryFn: ({ signal }) => api.lyrics(track, { source }, signal),
    staleTime: (q) => (q.state.data?.upgrading ? 1200 : 60000),
    refetchInterval: (q) =>
      q.state.data?.upgrading && q.state.dataUpdateCount < 22 ? 1200 : false,
    retry: 1,
  });
}
