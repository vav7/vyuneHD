import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import type { Track } from "./types";

export function lyricsQuery(track: Track, source = "") {
  return queryOptions({
    queryKey: ["waterfall-v3", source, track.source, track.id, track.duration],
    queryFn: ({ signal }) => api.lyrics(track, { source }, signal),
    staleTime: q => q.state.data?.upgrading ? 1200 : 60000,
    refetchInterval: q => q.state.data?.upgrading && q.state.dataUpdateCount < 22 ? 1200 : false,
    retry: false,
  });
}
