import type { Track } from './types';
import { api } from './api';

const MEM_CACHE = new Map<string, string>();
const IN_FLIGHT = new Map<string, Promise<string | null>>();
const LISTENERS = new Set<() => void>();
const MAX_ENTRIES = 400;

export function subscribeArtwork(cb: () => void): () => void {
  LISTENERS.add(cb);
  return () => LISTENERS.delete(cb);
}

function cacheKey(t: Pick<Track, 'id' | 'title' | 'artists' | 'album'>): string {
  const title = (t.title || '').trim().toLowerCase();
  const artist = (t.artists || []).join(', ').trim().toLowerCase();
  return `${t.id || ''}:${title}:${artist}`;
}

/** Check synchronous memory cache for verified studio artwork */
export function getCachedArtwork(track: Pick<Track, 'id' | 'title' | 'artists' | 'album'>): string | null {
  const key = cacheKey(track);
  return MEM_CACHE.get(key) || null;
}

/** Preload image into browser memory cache for zero-latency frame-1 paints */
export function preloadImage(url: string): void {
  if (!url || typeof window === 'undefined') return;
  const img = new Image();
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.src = url;
}

/** Save verified high-res studio artwork into client cache and pre-decode */
export function setCachedArtwork(track: Pick<Track, 'id' | 'title' | 'artists' | 'album'>, url: string): void {
  if (!url) return;
  const key = cacheKey(track);
  MEM_CACHE.set(key, url);
  preloadImage(url);
  if (MEM_CACHE.size > MAX_ENTRIES) MEM_CACHE.delete(MEM_CACHE.keys().next().value!);
  for (const cb of LISTENERS) cb();
}

/** Asynchronously resolve and pre-warm high-res studio artwork for a track */
export async function warmTrackArtwork(track: Track, signal?: AbortSignal): Promise<string | null> {
  const cached = getCachedArtwork(track);
  if (cached) return cached;

  const key = cacheKey(track);
  const existing = IN_FLIGHT.get(key);
  if (existing) return existing;

  const job = (async () => {
    try {
      const res = await api.artwork(track, signal);
      if (res?.thumb && !/(?:^|\/\/)(?:(?:i\d*\.)?ytimg\.com|img\.youtube\.com)\//i.test(res.thumb)) {
        setCachedArtwork(track, res.thumb);
        return res.thumb;
      }
    } catch {}
    return null;
  })().finally(() => {
    IN_FLIGHT.delete(key);
  });

  IN_FLIGHT.set(key, job);
  return job;
}
