import {change} from './preferences';
import {liveTrack} from "@/lib/types";
import { lyricsQuery } from '@/lib/lyricsQuery';
import {albumTitle} from "@/lib/types";
import {lookupCredits, needsCredits} from "../lib/credits";

import { queryClient } from '@/lib/queryClient';
import { currentTier, TIERS } from '@/lib/perf';
import { useSyncExternalStore } from 'react';
import { prewarmArtworkColor } from '@/lib/artworkColor';
import { isVideoThumbnail, ownsArtwork } from '@/lib/artwork';
import { getCachedArtwork, setCachedArtwork, warmTrackArtwork } from '@/lib/artworkCache';
import { readLS, writeLS } from './persist';
import { api, warmVideo, mvQueryKey } from '../lib/api';
import type { StreamResult, Track } from '../lib/types';

let releaseIframeFallback: () => void = () => {};
async function engageIframeFallback(el:HTMLAudioElement,id:string,volume:number) {
  const session=activeLoadSession;
  const fallback=await import('@/lib/iframeAudio');
  if(session!==activeLoadSession) return;
  releaseIframeFallback=fallback.releaseIframeFallback;
  await fallback.engageIframeFallback(el,id,volume);
}

/* ------------------------------ audio singleton ------------------------------ */

export const audio = new Audio();
audio.preload = 'auto';

/* ------------------------------ localStorage ------------------------------ */

const LS = {
  get<T>(key: string, fallback: T): T {
    return readLS(key, fallback);
  },
  set(key: string, val: unknown) {
    writeLS(key, val);
  },
};

/* ------------------------------ progress bus ------------------------------ */

type ProgressFn = (cur: number, dur: number) => void;
const progressSubs = new Set<ProgressFn>();
let rafId = 0;

function progressLoop() {
  const dur = audio.duration || 0;
  const cur = audio.currentTime || 0;
  progressSubs.forEach((fn) => fn(cur, dur));
  rafId = audio.paused || !progressSubs.size ? 0 : requestAnimationFrame(progressLoop);
}

function wakeProgress() {
  if(progressSubs.size && !rafId)rafId=requestAnimationFrame(progressLoop);
}
for(const event of ['play','pause','seeking','durationchange','loadedmetadata','emptied']) audio.addEventListener(event,wakeProgress);

/** Subscribe to time updates without re-rendering the view. Returns unsub. */
export function subscribeProgress(fn: ProgressFn): () => void {
  progressSubs.add(fn);
  if (!rafId) rafId = requestAnimationFrame(progressLoop);
  return () => {
    progressSubs.delete(fn);
    if (!progressSubs.size && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
}

/* ------------------------------ store ------------------------------ */

export interface PlayContext {
  type: 'search' | 'album' | 'playlist' | 'artist';
  title?: string;
}

export interface PlayerState {
  queue: Track[];
  index: number;
  current: Track | null;
  playing: boolean;
  loading: boolean;
  shuffle: boolean;
  repeat: 0 | 1 | 2;
  volume: number;
  muted: boolean;
  favorites: Track[];
  history: Track[];
  fullscreen: boolean;
  toast: string | null;
  sleepUntil: number | null;
  /** AutoPlay: keep topping the queue up with radio when it runs dry. */
  autoDj: boolean;
  /** Where the radio top-up section starts in the queue (null = none yet). */
  autoStart: number | null;
  sourceContext: PlayContext | null;

  /* actions */
  playQueue: (tracks: Track[], startIndex?: number, opts?: { shuffle?: boolean; context?: PlayContext }) => void;
  prefetch: (track: Track, priority?:boolean) => void;
  nextTrack: () => Track | null;
  enqueue: (t: Track) => void;
  enqueueAll: (tracks: Track[]) => void;
  restoreQueueItem: (t: Track, index: number) => void;
  enqueueNext: (t: Track) => void;
  removeFromQueue: (i: number) => void;
  moveInQueue: (from: number, to: number) => void;
  clearQueue: () => void;
  jump: (i: number) => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  toggle: () => void;
  seek: (sec: number) => void;
  toggleShuffle: (force?: boolean) => void;
  cycleRepeat: () => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleFavorite: (t: Track) => boolean;
  isFavorite: (id: string) => boolean;
  startRadio: (t: Track) => Promise<void>;
  setFullscreen: (open: boolean) => void;
  showToast: (msg: string, ms?: number) => void;
  setSleepTimer: (minutes: number | null) => void;
  setAutoDj: (on: boolean) => void;
  setTrackThumb: (url: string) => void;
  radioTopUp: () => void;
}

let shuffleOrder: number[] = [];
let pendingAutoplay = false;
let activeLoadSession = 0;
const prefetched = new Map<string, StreamResult>();
const prefetchedAt = new Map<string, number>();
const streamRequests = new Map<string, Promise<StreamResult>>();
const prefetchQueue: { track: Track; priority: boolean }[] = [];
let prefetchesActive = 0;
const PREFETCH_TTL_MS = 15 * 60_000;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function makeShuffleOrder(n: number): number[] {
  const o = [...Array(n).keys()];
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
}

const listeners = new Set<() => void>();
const snap = () => playerStore;
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {listeners.delete(fn)};
}
export function usePlayer() {
  return useSyncExternalStore(subscribe, snap);
}
function setPlayerStore(patch: Partial<PlayerState>) {
  if (patch.current !== undefined && patch.current?.id !== playerStore.current?.id)
    change({source:"",offset:0,mv:null});
  playerStore = {...playerStore,...patch};
  listeners.forEach(fn=>fn());
}
const restored = readLS<Partial<PlayerState>>('mc-player', {});

export let playerStore: PlayerState = {
  queue: restored.queue ?? [],
  index: restored.index ?? -1,
  current: null,
  playing: false,
  loading: false,
  shuffle: restored.shuffle ?? false,
  repeat: (restored.repeat ?? LS.get<number>('mc_repeat', 0)) as 0 | 1 | 2,
  volume: restored.volume ?? LS.get<number>('mc_vol', 0.9),
  muted: false,
  favorites: restored.favorites ?? LS.get<Track[]>('mc_favs', []),
  history: restored.history ?? LS.get<Track[]>('mc_history', []),
  fullscreen: false,
  toast: null,
  sleepUntil: null,
  autoDj: restored.autoDj ?? LS.get<boolean>('mc_autodj', true),
  autoStart: null,
  sourceContext: null,

  /* --------- internal helpers (not exposed) --------- */

  playQueue(tracks, startIndex = 0, opts) {
    const q = tracks.filter(Boolean);
    shuffleOrder = makeShuffleOrder(q.length);
    const targetIndex = Math.max(0, Math.min(startIndex, q.length - 1));
    const nextTrack = q[targetIndex];
    setPlayerStore({
      queue: q,
      index: targetIndex,
      current: nextTrack || null,
      loading: true,
      playing: true,
      autoStart: null,
      ...(opts?.context ? { sourceContext: opts.context } : {}),
    });
    if (opts?.shuffle && !snap().shuffle) setPlayerStore({ shuffle: true });
    void loadTrack(targetIndex);
  },
  prefetch(track, priority) {
    queuePrefetch(track,priority);
  },
  nextTrack(): Track | null {
    const queue = playerStore.queue;
    const index = playerStore.index;
    const shuffle = playerStore.shuffle;
    if (!queue.length || index < 0) return null;
    const pos = shuffle ? shuffleOrder.indexOf(index) : index;
    let next = pos + 1;
    if (next >= queue.length) {
      if (playerStore.repeat < 1) return null;
      next = 0;
    }
    const at = shuffle ? shuffleOrder[next] ?? 0 : next;
    return queue[at] ?? null;
  },
  restoreQueueItem(t, position) {
    const {queue, index, autoStart} = snap();
    const next = [...queue];
    next.splice(position, 0, t);
    setPlayerStore({queue: next, index: position <= index ? index + 1 : index,
      autoStart: autoStart != null && position <= autoStart ? autoStart + 1 : autoStart});
    shuffleOrder = makeShuffleOrder(next.length);
  },
  enqueueAll(tracks) {
    setPlayerStore({queue: [...snap().queue, ...tracks]});
    shuffleOrder = makeShuffleOrder(snap().queue.length);
  },
  enqueue(t) {
    setPlayerStore({ queue: [...snap().queue, t] });
    shuffleOrder = makeShuffleOrder(snap().queue.length);
  },
  enqueueNext(t) {
    const q = [...snap().queue];
    q.splice(snap().index + 1, 0, t);
    setPlayerStore({ queue: q });
    shuffleOrder = makeShuffleOrder(q.length);
    snap().showToast(`Next up: ${t.title}`);
  },
  removeFromQueue(i) {
    if (i === snap().index) return;
    const q = [...snap().queue];
    q.splice(i, 1);
    const autoStart = snap().autoStart;
    setPlayerStore({
      queue: q,
      index: i < snap().index ? snap().index - 1 : snap().index,
      autoStart: autoStart == null ? null : i < autoStart ? autoStart - 1 : autoStart,
    });
    shuffleOrder = makeShuffleOrder(q.length);
  },
  moveInQueue(from, to) {
    const q = [...snap().queue];
    const [m] = q.splice(from, 1);
    q.splice(to, 0, m);
    let idx = snap().index;
    if (idx === from) idx = to;
    else {
      if (from < idx && to >= idx) idx--;
      else if (from > idx && to <= idx) idx++;
    }
    setPlayerStore({ queue: q, index: idx });
  },
  clearQueue() {
    activeLoadSession++;
    clearStallTimer();
    clearTimeout(warmTimer);
    pendingAutoplay = false;
    audio.pause();
    audio.removeAttribute('src');
    setPlayerStore({ queue: [], index: -1, current: null, playing: false, loading: false });
    document.title = 'VYUNE • Feel Every Frequency';
  },
  jump(i) {
    void loadTrack(i);
  },
  next(auto = false) {
    const { queue, repeat } = snap();
    if (!queue.length) return;
    if (auto && repeat === 2) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      return;
    }
    let pos = posInOrder() + 1;
    if (pos >= queue.length) {
      if (repeat >= 1) pos = 0;
      else if (auto) {
        // YT-recommendation behaviour: top up with radio and glide on;
        // if the radio fetch is still in flight, wait briefly for it
        scheduleRadioTopUp();
        const after = snap().queue;
        if (after.length > queue.length) {
          void loadTrack(queue.length);
          return;
        }
        setTimeout(() => {
          const q2 = snap().queue;
          if (q2.length > snap().index) void loadTrack(snap().index + 1);
          else audio.pause();
        }, 1200);
        return;
      } else pos = 0;
    }
    void loadTrack(orderIndex(pos));
  },
  prev() {
    if (audio.currentTime > 3.5) {
      audio.currentTime = 0;
      return;
    }
    const { queue } = snap();
    if (!queue.length) return;
    let pos = posInOrder() - 1;
    if (pos < 0) pos = queue.length - 1;
    void loadTrack(orderIndex(pos));
  },
  toggle() {
    const { current } = snap();
    if (!current) return;
    if (!audio.src && snap().loading) {
      pendingAutoplay = !pendingAutoplay;
      setPlayerStore({ playing: pendingAutoplay });
      return;
    }
    if (!audio.src) {
      void loadTrack(snap().index >= 0 ? snap().index : 0); // restored session
      return;
    }
    if (audio.paused) {
      pendingAutoplay = true;
      setPlayerStore({ playing: true });
      audio.play().catch(() => {
        pendingAutoplay = false;
        setPlayerStore({ playing: false });
      });
    } else {
      pendingAutoplay = false;
      audio.pause();
      setPlayerStore({ playing: false, loading: false });
    }
  },
  seek(sec) {
    audio.currentTime = Math.max(0, sec);
  },
  toggleShuffle(force) {
    const on = force ?? !snap().shuffle;
    shuffleOrder = makeShuffleOrder(snap().queue.length);
    setPlayerStore({ shuffle: on });
  },
  cycleRepeat() {
    const r = (((snap().repeat as number) + 1) % 3) as 0 | 1 | 2;
    setPlayerStore({ repeat: r });
    LS.set('mc_repeat', r);
  },
  setVolume(v) {
    audio.volume = v;
    setPlayerStore({ volume: v, muted: false });
    LS.set('mc_vol', v);
  },
  toggleMute() {
    const m = !snap().muted;
    audio.volume = m ? 0 : snap().volume;
    setPlayerStore({ muted: m });
  },
  toggleFavorite(t) {
    const favs = snap().favorites;
    const i = favs.findIndex((f) => f.id === t.id);
    const nextFavs = i >= 0 ? favs.filter((_, k) => k !== i) : [t, ...favs].slice(0, 500);
    setPlayerStore({ favorites: nextFavs });
    LS.set('mc_favs', nextFavs);
    return i < 0;
  },
  isFavorite(id) {
    return snap().favorites.some((f) => f.id === id);
  },
  async startRadio(t) {
    snap().showToast('Starting radio…');
    try {
      const { tracks } = await api.radio(t);
      if (tracks?.length) snap().playQueue([t, ...tracks.filter((x) => x.id !== t.id)], 0);
      else snap().showToast('Radio unavailable for this track');
    } catch {
      snap().showToast('Radio unavailable');
    }
  },
  setFullscreen(open) {
    setPlayerStore({ fullscreen: open });
  },
  setAutoDj(on) {
    LS.set('mc_autodj', on);
    setPlayerStore({ autoDj: on });
    if (on) scheduleRadioTopUp();
  },
  setTrackThumb(url) {
    const s = snap();
    const cur = s.current;
    if (!cur || !url) return;
    const updated = { ...cur, thumb: url };
    setCachedArtwork(updated, url);
    prewarmArtworkColor(url);
    updateNowPlaying(updated);
    setPlayerStore({current: updated, queue: s.queue.map((t,i)=>i===s.index?updated:t)});
  },
  radioTopUp() {
    scheduleRadioTopUp();
  },
  setSleepTimer(minutes) {
    const until = minutes ? Date.now() + minutes * 60_000 : null;
    setPlayerStore({ sleepUntil: until });
    snap().showToast(until ? `Sleep timer: ${minutes} min` : 'Sleep timer cleared');
  },
  showToast(msg, ms = 2600) {
    setPlayerStore({ toast: msg });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setPlayerStore({ toast: null }), ms);
  },
};

/* --------- internal helpers --------- */

function posInOrder(): number {
  const { shuffle, index } = snap();
  return shuffle ? shuffleOrder.indexOf(index) : index;
}

function orderIndex(pos: number): number {
  const { shuffle, queue } = snap();
  if (!shuffle) return pos;
  const n = queue.length || 1;
  return shuffleOrder[((pos % n) + n) % n] ?? 0;
}

function updateNowPlaying(track: Track) {
  document.title = `${track.title}${track.artists?.length ? ' · ' + track.artists[0] : ''} • VYUNE`;
  try {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: (track.artists || []).join(', '),
        album: albumTitle(track) || 'VYUNE',
        artwork: [trackArtwork(track)].flatMap(src => src ? [{
          src,
          type: 'image/jpeg',
        }] : []),
      });
    }
  } catch {
    /* older browsers */
  }
  // history (dedup, cap 60)
  const hist = [track, ...snap().history.filter((t) => t.id !== track.id)].slice(0, 60);
  LS.set('mc_history', hist);
  setPlayerStore({ history: hist });
}

// Signed YouTube media URLs are resolved server-side. Keep their request
// context consistent instead of waiting for a failed cross-origin playback.
function playbackSource(stream: StreamResult) {
  return stream.proxy || stream.url;
}

function recordingKey(track: Track) {
  return JSON.stringify(['audio-v2', mvQueryKey(track), track.mvVideoId, track.isUpload, track.explicit,
    track.recordingId, track.durationSec, track.language, track.edition, track.subtitle,
    track.playlistItem || track.fromPlaylist, ownsArtwork(track)]);
}

async function resolveStream(track: Track, refresh = false,warm: boolean | "next" = false): Promise<StreamResult> {
  const identity = recordingKey(track);
  const direct = liveTrack(track) || track.mvVideoId === track.id;
  if (!refresh && !direct) {
    const ready = prefetched.get(identity);
    if (ready) {
      prefetched.delete(identity);
      const cachedAt = prefetchedAt.get(identity) || 0;
      prefetchedAt.delete(identity);
      if (Date.now() - cachedAt < PREFETCH_TTL_MS) return ready;
    }
  }
  const key = identity + (refresh?':refresh':'');
  const pending = streamRequests.get(key);
  if (pending) return pending;
  // Share overlapping prefetch/play requests. A failed normal request is
  // allowed to fall through immediately; a forced refresh is reserved for
  // the audio element's actual playback-error recovery path.
  const request = api.stream(track, refresh, undefined, warm).finally(() => streamRequests.delete(key));
  streamRequests.set(key, request);
  return request;
}

let recoveryCount = 0;
let lastRecoveryAt = 0;
let recoveringSession = -1;
let stallTimer: ReturnType<typeof setTimeout> | null = null;

function clearStallTimer() {
  if (stallTimer) clearTimeout(stallTimer);
  stallTimer = null;
}

async function recoverStream(track: Track, shouldResume: boolean) {
  const session = activeLoadSession;
  if (recoveringSession === session || recoveryCount >= 2 || snap().current?.id !== track.id) return;
  if (Date.now() - lastRecoveryAt < 3000) return;
  recoveringSession = session;
  recoveryCount++;
  lastRecoveryAt = Date.now();
  clearStallTimer();
  const resumeAt = audio.currentTime || 0;
  setPlayerStore({ loading: true });
  try {
    const fallback = await resolveStream(track, true);
    if (session !== activeLoadSession) return;
    const fallbackSrc = playbackSource(fallback);
    if (fallbackSrc) {
      audio.src = fallbackSrc;
      applyVolume();
      const restorePosition = () => {
        audio.removeEventListener('loadedmetadata', restorePosition);
        if (session === activeLoadSession && resumeAt > 0.5 && Number.isFinite(audio.duration)) {
          audio.currentTime = Math.min(resumeAt, Math.max(0, audio.duration - 0.25));
        }
      };
      audio.addEventListener('loadedmetadata', restorePosition);
      if (shouldResume) await audio.play();
    }
  } catch {
    if (session === activeLoadSession) {
      if (liveTrack(track) && track.source === 'yt' && /^[\w-]{11}$/.test(track.id)) {
        try {
          await engageIframeFallback(audio, track.id, snap().muted ? 0 : snap().volume);
          if (session !== activeLoadSession) return;
          if (shouldResume) await audio.play();
          return;
        } catch {
          releaseIframeFallback();
        }
      }
      if (session !== activeLoadSession) return;
      pendingAutoplay = false;
      audio.pause();
      setPlayerStore({ playing: false });
    }
  } finally {
    if (recoveringSession === session) recoveringSession = -1;
    if (session === activeLoadSession) setPlayerStore({ loading: false });
  }
}

function scheduleStreamRecovery(delay: number) {
  if (audio.paused || recoveringSession === activeLoadSession || recoveryCount >= 2) return;
  clearStallTimer();
  stallTimer = setTimeout(() => {
    const track = snap().current;
    if (track) void recoverStream(track, true);
  }, delay);
}

// Resolve artwork and MV only after playback stabilizes, never for every pointer or focus event.
let warmTimer: ReturnType<typeof setTimeout>;
function warmNowPlaying(track: Track) {
  if (!track.title || !track.artists?.[0] || !TIERS[currentTier()].motion) return;
  clearTimeout(warmTimer);
  warmTimer = setTimeout(() => {
    if (snap().current?.id !== track.id || audio.paused) return;
    if(localStorage.getItem("vy-live-art")!=="off" && !track.mvVideoId) void queryClient.prefetchQuery({
      queryKey: ['apple-motion-v3', track.id, track.title, track.artists.join('|'), track.album],
      queryFn: ({ signal }) => api.appleMotion(track, signal),
      staleTime: 24 * 60 * 60_000,
    });
    if (track.officialVideoId) warmVideo(track.officialVideoId);
    if (!track.mvVideoId && !track.officialVideoId && !liveTrack(track)) void queryClient.fetchQuery({
      queryKey: mvQueryKey(track),
      queryFn: ({ signal }) => api.resolveMv(track, signal),
      staleTime: (query) => query.state.data?.videoId ? 6 * 3600_000 : 300_000,
    }).then(mv => {
      if (mv.videoId && snap().current?.id === track.id && !audio.paused) warmVideo(mv.videoId);
    }).catch(() => {});
  }, 400);
}

function queuePrefetch(track: Track, priority = false) {
  if (!track?.id || snap().current?.id === track.id) return;
  if (liveTrack(track)) {
    warmVideo(track.id);
    void resolveStream(track, false, true).catch(() => {});
    return;
  }
  const identity = recordingKey(track);
  if (prefetched.has(identity) || streamRequests.has(identity)) return;
  if (prefetchQueue.some((queued) => recordingKey(queued.track) === identity)) return;

  // Pre-warm artwork for the upcoming track
  if (!track.thumb) {
    void warmTrackArtwork(track);
  }

  if (priority) prefetchQueue.unshift({ track, priority });
  else prefetchQueue.push({ track, priority });
  // Pointer movement over search results should never create a long queue
  // of requests for tracks the listener has already passed.
  while (prefetchQueue.length > 2) prefetchQueue.pop();
  drainPrefetchQueue();
}

function drainPrefetchQueue() {
  while (prefetchesActive < 2 && prefetchQueue.length) {
    const { track, priority } = prefetchQueue.shift()!;
    const identity = recordingKey(track);
    if (snap().current?.id === track.id || prefetched.has(identity) || streamRequests.has(identity)) continue;
    prefetchesActive++;
    void resolveStream(track,false,priority ? "next" : true)
      .then((stream) => {
        if (snap().current?.id === track.id) return;
        prefetched.set(identity, stream);
        prefetchedAt.set(identity, Date.now());
        while (prefetched.size > 3) {
          const oldest = prefetched.keys().next().value!;
          prefetched.delete(oldest);
          prefetchedAt.delete(oldest);
        }
      })
      .catch(() => {})
      .finally(() => {
        prefetchesActive--;
        drainPrefetchQueue();
      });
  }
}

async function loadTrack(index: number, autoplay = true) {
  const { queue } = snap();
  if (index < 0 || index >= queue.length) return;
  const track = queue[index];
  const session = ++activeLoadSession;

  // 1. Immediately pause old playback and abort old media buffering
  pendingAutoplay = autoplay;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  clearStallTimer();
  recoveryCount = 0;
  lastRecoveryAt = 0;
  releaseIframeFallback();

  setPlayerStore({ index, current: track, loading: true, playing: autoplay });
  // Put audio ahead of the artwork and album lookups on the browser connection pool.
  const streamRequest = resolveStream(track);
  void queryClient.prefetchQuery(lyricsQuery(track));

  prewarmArtworkColor(track.thumb);
  updateNowPlaying(track);

  if (!ownsArtwork(track)) {
    if (!track.thumb || track.isUpload || isVideoThumbnail(track.thumb)) {
      void warmTrackArtwork(track).then(thumb => {
        if (!thumb || thumb === track.thumb || session !== activeLoadSession || snap().current?.id !== track.id) return;
        const updated = { ...snap().current!, thumb };
        setPlayerStore({ current: updated });
        prewarmArtworkColor(thumb);
        updateNowPlaying(updated);
      }).catch(() => {});
    } else if (getCachedArtwork(track) !== track.thumb) {
      setCachedArtwork(track, track.thumb);
    }
  }

  let streamResolved = false;
  try {
    const stream = await streamRequest;
    if (session !== activeLoadSession || snap().current?.id !== track.id) return; // skipped while resolving

    const chosenSrc = playbackSource(stream);
    if (!chosenSrc) throw new Error('no_stream_url');

    audio.src = chosenSrc;
    applyVolume();
    streamResolved = true;

    if (pendingAutoplay) {
      setPlayerStore({ loading: true, playing: true });
      audio.play().catch((playErr) => {
        if (session !== activeLoadSession) return;
        if (playErr?.name === 'AbortError') return;
        if (playErr?.name === 'NotAllowedError') {
          pendingAutoplay = false;
          setPlayerStore({ loading: false, playing: false });
          snap().showToast('Playback was blocked by browser. Press Play to start.', 4000);
          return;
        }
        void recoverStream(track, pendingAutoplay);
      });
    } else {
      pendingAutoplay = false;
      setPlayerStore({ loading: false });
    }
  } catch (error) {
    if (session !== activeLoadSession || snap().current?.id !== track.id) return;

    // Retry refreshing the stream once
    try {
      recoveryCount = 1;
      lastRecoveryAt = Date.now();
      const fallback = await resolveStream(track, true);
      if (session !== activeLoadSession || snap().current?.id !== track.id) return;
      const fallbackSrc = playbackSource(fallback);
      if (fallbackSrc) {
        audio.src = fallbackSrc;
        applyVolume();
        if (pendingAutoplay) await audio.play();
        if (session !== activeLoadSession) return;
        setPlayerStore({ loading: false, playing: !audio.paused });
        return;
      }
    } catch {
      if (session !== activeLoadSession) return;
      // Last resort for YouTube: iframe audio fallback
      if (liveTrack(track) && track.source === 'yt' && /^[\w-]{11}$/.test(track.id)) {
        try {
          await engageIframeFallback(audio, track.id, snap().muted ? 0 : snap().volume);
          if (session !== activeLoadSession || snap().current?.id !== track.id) {
            releaseIframeFallback();
            return;
          }
          if (pendingAutoplay) await audio.play();
          if (session !== activeLoadSession) return;
          setPlayerStore({ loading: false, playing: !audio.paused });
          return;
        } catch {
          releaseIframeFallback();
        }
      }
    }

    if (session !== activeLoadSession) return;
    audio.pause();
    pendingAutoplay = false;
    if (!streamResolved) {
      audio.removeAttribute('src');
    }
    setPlayerStore({ playing: false, loading: false });
    const detail =
      error instanceof Error && error.name === 'NotAllowedError'
        ? 'Playback was blocked by the browser. Press Play to start this song.'
        : `Couldn’t play “${track.title}”. Press Play to retry.`;
    snap().showToast(detail, 5000);
  } finally {
    if (session === activeLoadSession && snap().current?.id === track.id && !pendingAutoplay) {
      setPlayerStore({ loading: false });
    }
  }
}

/* YouTube-style autoplay: keep YouTube's own suggested queue going when
   the queue runs dry. JioSaavn tracks are matched to a catalog seed server
   side, while their original JioSaavn stream remains the selected source. */
let toppingUp = false;
function scheduleRadioTopUp() {
  const { queue, index, current, autoDj } = snap();
  if (!autoDj) return;
  if (!current || toppingUp || queue.length - index > 2) return;
  toppingUp = true;
  api
    .radio(current)
    .then(({ tracks }) => {
      if (!tracks?.length) return;
      const have = new Set(snap().queue.map((t) => t.id));
      const currentTitle = current.title?.toLowerCase().replace(/[\s\W]+/g, ' ').trim() || '';
      const fresh = tracks
        .filter((t) => {
          if (have.has(t.id) || t.id === current.id) return false;
          const tTitle = t.title?.toLowerCase().replace(/[\s\W]+/g, ' ').trim() || '';
          if (currentTitle && (tTitle === currentTitle || (currentTitle.length > 5 && (tTitle.startsWith(currentTitle) || currentTitle.startsWith(tTitle))))) return false;
          return true;
        })
        .slice(0, 20);
      if (fresh.length) {
        const before = snap().queue.length;
        setPlayerStore({ queue: [...snap().queue, ...fresh], autoStart: snap().autoStart ?? before });
        // If the song ended while radio was still resolving, start the first
        // recommendation as soon as it arrives instead of leaving playback
        // paused until the listener presses Next.
        const reachedEnd = audio.ended || (audio.duration > 0 && audio.currentTime >= audio.duration - 0.5);
        if (reachedEnd && snap().current === current) void loadTrack(before);
      }
    })
    .catch(() => {})
    .finally(() => {
      toppingUp = false;
    });
}

function schedulePrefetch() {
  const { queue, current } = snap();
  const track = queue[orderIndex(posInOrder()+1)];
  if (track && track.id!==current?.id) queuePrefetch(track,true);
}

/* --------- audio element events --------- */

audio.addEventListener('play', () => setPlayerStore({ playing: true }));
audio.addEventListener('playing', () => {
  pendingAutoplay = false;
  clearStallTimer();
  setPlayerStore({ playing: true, loading: false });
  schedulePrefetch();
  const upcoming = playerStore.nextTrack();
  if (upcoming) void queryClient.prefetchQuery(lyricsQuery(upcoming));
  const track = snap().current;
  if (!track) return;
  warmNowPlaying(track);
  if (!needsCredits(track)) return;
  const session = activeLoadSession;
  void queryClient.fetchQuery({
    queryKey: ['credits', track.source, track.id, track.title, track.artists.join('|')],
    queryFn: ({signal}) => lookupCredits(track,signal),
    staleTime: 3600_000, retry: false,
  }).then(credits => {
    const current = snap().current;
    if (session !== activeLoadSession || !current || current.id !== track.id) return;
    setPlayerStore({ current: { ...current, ...credits } });
  }).catch(() => {});

});
audio.addEventListener('pause', () => {
  clearStallTimer();
  clearTimeout(warmTimer);
  if (!pendingAutoplay && !snap().loading) setPlayerStore({ playing: false });
});
audio.addEventListener('canplay', () => {
  if ((snap().playing || pendingAutoplay) && audio.paused) audio.play().catch(() => {});
});
audio.addEventListener('timeupdate', clearStallTimer);
audio.addEventListener('waiting', () => scheduleStreamRecovery(4500));
audio.addEventListener('stalled', () => scheduleStreamRecovery(6500));
audio.addEventListener('timeupdate', () => {
  const { queue, index } = snap();
  if (index >= 0 && queue.length - index <= 2 && audio.duration - audio.currentTime <= 45) {
    scheduleRadioTopUp();
  }
});
audio.addEventListener('ended', () => {
  setPlayerStore({ playing: false });
  snap().next(true);
});
audio.addEventListener('loadedmetadata', () => {
  // fill missing durations from the element — metadata is truth
  const st = snap();
  const cur = st.current;
  if (cur && (!cur.duration || cur.duration <= 0) && isFinite(audio.duration)) {
    const updated = { ...cur, duration: Math.round(audio.duration) };
    setPlayerStore({
      current: updated,
      queue: st.queue.map((t, i) => (i === st.index ? updated : t)),
    });
  }
  try {
    navigator.mediaSession.setPositionState?.({
      duration: audio.duration || 0,
      playbackRate: 1,
      position: audio.currentTime || 0,
    });
  } catch {
    /* noop */
  }
});
audio.addEventListener('error', () => {
  const track = snap().current;
  if (!track || snap().loading || !audio.error) return;
  void recoverStream(track, snap().playing || !audio.paused);
});

if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => audio.play().catch(() => {}));
  ms.setActionHandler('pause', () => audio.pause());
  ms.setActionHandler('previoustrack', () => snap().prev());
  ms.setActionHandler('nexttrack', () => snap().next(false));
  ms.setActionHandler('seekto', (d) => {
    if (d.seekTime != null) audio.currentTime = d.seekTime;
  });
}

/* ------------------------------ the store ------------------------------ */

export const getPlayerState = snap;
let saveTimer: ReturnType<typeof setTimeout>;
function saveSession() {
  clearTimeout(saveTimer);
  writeLS('mc-player',{
    queue: playerStore.queue,
    index: playerStore.index,
    shuffle: playerStore.shuffle,
    repeat: playerStore.repeat,
    volume: playerStore.volume,
    favorites: playerStore.favorites,
    history: playerStore.history,
    autoDj: playerStore.autoDj,
  });
}
subscribe(()=>{
  clearTimeout(saveTimer);
  saveTimer=setTimeout(saveSession,400);
});
window.addEventListener('pagehide',saveSession);

/* ---------- volume control + sleep timer daemon ---------- */

function applyVolume() {
  const target = snap().muted ? 0 : snap().volume;
  audio.volume = target;
}

// sleep timer
setInterval(() => {
  const st = snap();
  if (st.sleepUntil && Date.now() >= st.sleepUntil) {
    st.setSleepTimer(null);
    audio.pause();
    st.showToast('Sleep timer — playback paused. Good night.');
  }
}, 5000);

/* hydrate audio + restore last session's now-playing (no autoplay) */
{
  const s = snap();
  audio.volume = s.muted ? 0 : s.volume;
  if (!s.current && s.queue.length && s.index >= 0 && s.index < s.queue.length) {
    setPlayerStore({ current: s.queue[s.index] });
    document.title = `${s.queue[s.index].title} • VYUNE`;
  }
}

/* debug/test handles (audio is a singleton, not in the DOM) */
(window as unknown as { __mcAudio: HTMLAudioElement }).__mcAudio = audio;
(window as unknown as { __mcPlayer: typeof playerStore }).__mcPlayer = playerStore;

export function trackArtwork(track: Track) {
  return ownsArtwork(track) ? track.thumb : getCachedArtwork(track) || track.thumb;
}
