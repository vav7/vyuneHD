import { queryClient } from "./queryClient";
import { albumTitle, exactCaptions, liveTrack } from "./types";
/* api.ts — typed API client (thin fetch layer; TanStack React Query owns caching) */

import type {
  AlbumPage, AppleArtistArt, AppleMotionArt, ArtistPage, Card, GenreCategory, LyricsResult, Playlist,
  SearchFilter, SearchPageResult, SearchStatus, SearchResult, SearchRow, StreamResult, Track,
} from './types';

async function getJSON<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal, priority: url.startsWith("/api/stream?") ? "high" : "auto" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

const enc = encodeURIComponent;

function supportsOpusMse(): boolean {
  return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/webm; codecs="opus"');
}

export const api = {
  search: (q: string, type = 'songs', signal?: AbortSignal) =>
    getJSON<SearchResult>(`/api/search?q=${enc(q)}&type=${enc(type)}`, signal),

  suggest: (q: string, signal?: AbortSignal) =>
    getJSON<SearchStatus & { items: string[]; rows?: SearchRow[] }>(`/api/suggest?q=${enc(q)}`, signal),

  /** The Search tab: one page of rows under a filter chip. */
  searchPage: (q: string, filter: SearchFilter, signal?: AbortSignal) =>
    getJSON<SearchPageResult>(`/api/search/page?q=${enc(q)}&filter=${enc(filter)}`, signal),
  searchMore: (q: string, token: string, filter: SearchFilter, signal?: AbortSignal) =>
    getJSON<SearchPageResult>(`/api/search/more?q=${enc(q)}&token=${enc(token)}&filter=${enc(filter)}`, signal),
  typeahead: (q: string, signal?: AbortSignal) =>
    getJSON<SearchStatus & { rows: SearchRow[] }>(`/api/search/typeahead?q=${enc(q)}`, signal),

  saavnSearch: (q: string, signal?: AbortSignal) =>
    getJSON<{ results: Track[] }>(`/api/saavn/search?q=${enc(q)}`, signal),

  stream: (track: Track, refresh = false, signal?: AbortSignal, warm:boolean|'next'=false) => {
    const warmPath='/api/audio/warm/'+enc(track.id);
    const p = new URLSearchParams({
      id: track.id,
      title: track.title || '',
      artist: (track.artists || []).join(', '),
      album: albumTitle(track) || '',
      duration: String(track.durationSec || track.duration || ''),
    });
    if (warm === "next" && !(navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData &&
        !matchMedia("(prefers-reduced-data: reduce)").matches) p.set("next","1");
    if (typeof track.explicit === 'boolean') p.set('explicit', track.explicit ? '1' : '0');
    if (track.recordingId) p.set('recordingId', track.recordingId);
    if (track.language) p.set('language', track.language);
    if (track.edition) p.set('edition', track.edition);
    if (track.subtitle) p.set('subtitle', track.subtitle);
    if (supportsOpusMse()) p.set('codec', 'opus');
    if (track.source) p.set('source', track.source);
    if (track.isrc) p.set('isrc', track.isrc);
    if (track.officialVideoId === track.id) p.set('omv', '1');
    if (track.playlistItem || track.fromPlaylist) p.set('playlist', '1');
    // A deliberately selected video keeps its own audio even in a playlist.
    // An ordinary playlist OMV has only officialVideoId and still prefers studio audio.
    if (liveTrack(track)) p.set('videoAudio', '1');
    if (track.isUpload || track.isVideo) p.set('upload', '1');
    if (refresh) p.set('refresh', '1');
    return getJSON<StreamResult>((warm?warmPath:'/api/stream')+'?'+p, signal);
  },

  lyrics: (
    track: Track,
    opts: { source?: string; refresh?: boolean } = {},
    signal?: AbortSignal,
  ) => {
    const p = new URLSearchParams({
      title: track.title || '',
      artist: (track.artists || []).join(', ') || '',
      album: albumTitle(track) || '',
      duration: track.duration ? String(track.duration) : '',
    });
    for (const field of ['recordingId','revision','albumId','edition','subtitle','language'] as const) {
      if (track[field]) p.set(field, String(track[field]));
    }
    if (typeof track.explicit === 'boolean') p.set('explicit', track.explicit ? '1' : '0');
    if(exactCaptions(track)) p.set('live','1');
    if (track.source === 'yt') p.set('videoId', track.id);
    if(track.isrc) p.set('isrc',track.isrc);
    if(track.appleMusicId) p.set('musicId',track.appleMusicId);
    if(track.source==='deezer') p.set('catalogId',track.id);
    if (track.channel) p.set('channel', track.channel);
    const hint = (track as Track & { _q?: string })._q;
    if (hint) p.set('q', hint);
    if (opts.source) p.set('source', opts.source);
    if (opts.refresh) p.set('refresh', '1');
    return getJSON<LyricsResult>(`/api/lyrics?${p}`, signal);
  },

  genres: () => getJSON<{ categories: GenreCategory[] }>('/api/genres'),
  genrePlaylists: (params: string) =>
    getJSON<{ items: Card[]; sections: { title: string; items: Card[] }[] }>(`/api/genres/playlists?params=${enc(params)}`),
  /** The home page's rows: YouTube Music's own playlists, grouped into themes. */
  discovery:(mood:string, signal?:AbortSignal)=>getJSON<{filters:string[];rows:{title:string;items:(Card|Track)[]}[]}>("/api/discovery?mood="+enc(mood),signal),
  home: () =>
    getJSON<{
      charts: { tracks: Track[]; items: Card[] };
      newReleases?: Card[];
      global: { tracks: Track[] };
      genres: { categories: GenreCategory[] };
      curated: { rows: { id: string; title: string; detail: string; items: Card[] }[] };
      apple?: { playlists: Card[] };
    }>('/api/home'),
  charts: () => getJSON<{ tracks: Track[]; items: Card[] }>('/api/charts'),
  playlist: (id: string, full = false) => getJSON<Playlist>(`/api/playlist?id=${enc(id)}${full ? '&full=1' : ''}`),
  artistPreview: (id: string, signal?: AbortSignal) => getJSON<ArtistPage>(`/api/artist?preview=1&id=${enc(id)}`, signal),
  artist: (id: string, signal?: AbortSignal) => getJSON<ArtistPage>(`/api/artist?id=${enc(id)}`, signal),
  album: (id: string) => getJSON<AlbumPage>(`/api/album?id=${enc(id)}`),
  artwork: (track: Track, signal?: AbortSignal) => {
    const p = new URLSearchParams({
      title: track.title || '',
      artist: (track.artists || []).join(', '),
      album: albumTitle(track) || '',
      duration: track.duration ? String(track.duration) : '',
    });
    if (track.source === 'yt' && /^[\w-]{11}$/.test(track.id)) p.set('omv', track.id);
    return getJSON<{ thumb: string | null; candidates?: { source: string; thumb: string; album?: string | null }[] }>(
      `/api/artwork?${p}`,
      signal,
    );
  },
  radio: (track: Track | string) => {
    if (typeof track === 'string') return getJSON<{ tracks: Track[] }>(`/api/radio?id=${enc(track)}`);
    const p = new URLSearchParams({
      id: track.source === 'yt' ? track.id : '',
      title: track.title || '',
      artist: (track.artists || []).join(', '),
      album: albumTitle(track) || '',
      duration: track.duration ? String(track.duration) : '',
    });
    return getJSON<{ tracks: Track[] }>(`/api/radio?${p}`);
  },
  identify: (title: string, artist: string, duration?: number) =>
    getJSON<{ isrc: string | null; canonical: unknown; confidence: number }>(
      `/api/identify?title=${enc(title)}&artist=${enc(artist)}${duration ? `&duration=${duration}` : ''}`,
    ),

  /** Apple's own artist banner: hero, logo and the looping motion clip. */
  appleArtist: (name: string, signal?: AbortSignal) =>
    getJSON<AppleArtistArt>(`/api/apple-artist?name=${enc(name)}`, signal),
  /** Extra HD pictures of an artist (Deezer, JioSaavn) for the slow slideshow. */
  artistImages: (name: string, id: string, signal?: AbortSignal) =>
    getJSON<{ images: string[] }>(`/api/artist-images?name=${enc(name)}&id=${enc(id)}`, signal),
  appleMotion: (track: Track, signal?: AbortSignal) => {
    const p = new URLSearchParams({
      title: track.title || '',
      artist: track.artists?.[0] || '',
      artists: (track.artists || []).join('|'),
      album: albumTitle(track) || '',
    });
    return getJSON<AppleMotionArt>(`/api/apple/motion?${p}`, signal);
  },
  resolveMv: async (track: Track, signal?: AbortSignal) => {
    try {
      const p = new URLSearchParams({
        id: track.id || '',
        title: track.title || '',
        artist: (track.artists || []).join(', '),
        album: albumTitle(track) || '',
        duration: track.duration ? String(track.duration) : '',
      });
      if(track.isrc)p.set('isrc',track.isrc);
      if (track.officialVideoId) p.set('mvVideoId', track.officialVideoId);
      if (liveTrack(track)) p.set('video', '1');
      return await getJSON<{ videoId: string | null; title?: string; thumbnail?: string; available?: boolean }>(`/api/mv/resolve?${p}`, signal);
    } catch {
      return { videoId: null, available: false };
    }
  },
};

export const mvQueryKey = (track:Track) => ["mv-resolve-v11", track.source, track.id, track.title,
  track.artists, albumTitle(track), track.duration, track.isrc, track.officialVideoId, liveTrack(track)] as const;

export const videoStreamUrl = (videoId: string) => `/api/video/${encodeURIComponent(videoId)}`;

/** Same-origin image proxy (CORS-proof thumbnails for canvas/strict contexts). */
export const proxiedImg = (url: string) => `/api/img?url=${encodeURIComponent(url)}`;

/** Warm only the MP4 header for a deliberate hover or the current song. */
export function warmVideo(videoId: string) {
  if (!/^[\w-]{11}$/.test(videoId) ||
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData ||
      matchMedia("(prefers-reduced-data: reduce)").matches) return;
  void queryClient.prefetchQuery({
    queryKey: ["video-opening", videoId],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await fetch(videoStreamUrl(videoId), { headers: { Range: "bytes=0-262143" }, signal });
      if (res.status !== 206) {
        await res.body?.cancel();
        throw new Error("Video preview unavailable");
      }
      return (await res.arrayBuffer()).byteLength;
    },
  });
}
