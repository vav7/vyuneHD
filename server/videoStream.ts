import { Readable } from 'node:stream';
import { Ytdl, createPoTokenProvider, type VideoFormat, type VideoInfo } from '@distube/ytdl-core';
import { TTLCache, AsyncResolver, withTimeout } from './cache.ts';
import { mediaHeaders, resilientFetch } from './network.ts';
import { getYT, visionPlayer } from './yt.ts';

const INITIAL_BYTES = 256 * 1024;
const MAX_CHUNK = 2 * 1024 * 1024;
const IOS_SAFE_LIMIT = 16 * 1024 * 1024;
type Format = {
  itag: number; contentLength?: string | number; height?: number; bitrate?: number;
  mimeType?: string; container?: string; codecs?: string; url?: string;
};
type Entry = ({ directUrl: string; format: Format; info?: never } |
  { info: VideoInfo; format: VideoFormat; directUrl?: never }) & { opening?: Uint8Array<ArrayBuffer> };

const videoFormatCache = new TTLCache<Entry>({ max: 16, ttl: 3 * 3600_000 });
const ytdlReadyCache = new TTLCache<VideoInfo>({ max: 16, ttl: 4 * 3600_000 });
const warmups = new AsyncResolver(ytdlReadyCache, { ttl: 4 * 3600_000, negativeTtl: 30_000 });
const inFlight = new Map<string, Promise<Entry | null>>();
let ytdlPromise: Promise<Ytdl> | undefined;

function getYtdl() {
  return ytdlPromise ??= createPoTokenProvider({ fetch: resilientFetch })
    .then(getPoToken => new Ytdl({ fetch: resilientFetch, getPoToken }))
    .catch(() => new Ytdl({ fetch: resilientFetch }));
}

function sameRendition(a: Format, b: Format) {
  return a.itag === b.itag && Number(a.contentLength) > 0 && Number(a.contentLength) === Number(b.contentLength);
}

function pickFormat<T extends Format>(formats: T[], pinned?: Format): T | undefined {
  if (pinned) return formats.find(f => sameRendition(f, pinned));
  const score = (f: T) => {
    const codec = f.codecs || f.mimeType || '';
    return (f.height! >= 480 ? 5000 : 0) + (/avc1|h264/i.test(codec) ? 3000 : /av01/i.test(codec) ? 0 : 1500) + f.height!;
  };
  return formats.filter(f => Number(f.contentLength) > 0 && f.height! >= 360 && f.height! <= 1080 &&
    (f.container === 'mp4' || f.mimeType?.startsWith('video/mp4')))
    .sort((a, b) => score(b) - score(a) || (b.bitrate || 0) - (a.bitrate || 0))[0];
}

async function resolveIosFastEntry(videoId: string, pinned?: Format): Promise<Entry | null> {
  const yt = await getYT();
  const raw = await withTimeout(yt.actions.execute('/player', { videoId, client: 'IOS' }), 4000, null);
  return directEntry(raw?.data?.streamingData?.adaptiveFormats, pinned);
}

function directEntry(formats: Format[] = [], pinned?: Format): Entry | null {
  const format = pickFormat(formats.filter(f => f.url && f.mimeType?.startsWith('video/')), pinned);
  return format?.url ? { directUrl: format.url, format } : null;
}

async function visionEntry(videoId: string, pinned?: Format) {
  const data = await visionPlayer(videoId);
  return directEntry(data?.streamingData?.adaptiveFormats, pinned);
}

// Keep all formats in the warmed info. Its highest resolution may have a
// different encoding from the one already buffered by the browser.
async function warmYtdlEntry(videoId: string, pinned?: Format): Promise<Entry | null> {
  const info: VideoInfo | null = await warmups.resolve(videoId, async () => {
    try {
      const ytdl = await getYtdl();
      return await ytdl.getInfo('https://www.youtube.com/watch?v=' + videoId, { signal: AbortSignal.timeout(15000) });
    } catch { return null; }
  });
  if (!info) return null;
  const format = pickFormat(info.formats.filter(f => f.hasVideo && !f.isHLS && !f.isDrm && !f.isOtf), pinned);
  return format ? { info, format } : null;
}

function scheduleYtdlWarmup(videoId: string) {
  if (ytdlReadyCache.has(videoId)) return;
  setTimeout(() => {
    if (videoFormatCache.has(videoId)) void warmYtdlEntry(videoId);
  }, 2500).unref();
}

function resolveShared(videoId: string, pinned?: Format) {
  const pending = inFlight.get(videoId);
  if (pending) return pending;
  const request = (async () => {
    const ios = resolveIosFastEntry(videoId, pinned).catch(() => null);
    const fast = await withTimeout(ios, 220, null);
    // Hedge only slow or unavailable IOS player calls. Never wait on a
    // full ytdl lookup while either fast client can supply the header.
    const direct = fast ?? await Promise.any([ios, visionEntry(videoId, pinned)].map(async task => {
      const hit = await task;
      if (!hit) throw new Error('No direct video');
      return hit;
    })).catch(() => null);
    const entry = direct ?? await warmYtdlEntry(videoId, pinned);
    if (entry) videoFormatCache.set(videoId, entry);
    if (direct) scheduleYtdlWarmup(videoId);
    return entry;
  })().finally(() => inFlight.delete(videoId));
  inFlight.set(videoId, request);
  return request;
}

async function openRange(entry: Entry, start: number, end: number, signal: AbortSignal) {
  if (entry.info && !entry.directUrl) {
    const ytdl = await getYtdl();
    const stream = ytdl.download(entry.info, { format: entry.format as VideoFormat, range: { start, end }, signal, chunkSize: MAX_CHUNK });
    return (Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>).getReader();
  }
  const headers = mediaHeaders(new URL(entry.directUrl), 'IOS');
  headers.Range = 'bytes=' + start + '-' + end;
  const up = await resilientFetch(entry.directUrl, { headers, signal });
  const length = up.headers.get('content-length');
  if (up.status !== 206 || !up.body ||
      up.headers.get('content-range') !== 'bytes ' + start + '-' + end + '/' + entry.format.contentLength ||
      (length !== null && Number(length) !== end - start + 1)) {
    await up.body?.cancel();
    throw new Error('Invalid upstream range: ' + up.status);
  }
  return up.body.getReader();
}

// Even a non-ranged GET uses bounded upstream reads. If the CDN drops a
// connection mid-body, resume at the first byte the browser hasn't received.
function rangeBody(id: string, entry: Entry, start: number, end: number, signal: AbortSignal | null) {
  const stop = new AbortController();
  const connection = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  let offset = start, limit = start, failures = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let deadline: AbortController;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (!connection.aborted) {
        if (!reader) {
          if (!failures && !entry.info && offset >= IOS_SAFE_LIMIT && ytdlReadyCache.has(id))
            entry = await warmYtdlEntry(id, entry.format) ?? entry;
          // Browser ranges start after the 256 KiB opening, so a 2 MiB
          // read can straddle the handoff. Split the upstream read only.
          const boundary = !entry.info && offset < IOS_SAFE_LIMIT ? IOS_SAFE_LIMIT - 1 : end;
          limit = Math.min(end, boundary, offset + MAX_CHUNK - 1);
          deadline = new AbortController();
        }
        const timer = setTimeout(() => deadline.abort(), !reader && !failures ? 2400 : 8000);
        try {
          reader ??= await openRange(entry, offset, limit, AbortSignal.any([connection, deadline.signal]));
          const { value, done } = await reader.read();
          if (done || !value?.length || offset + value.length > limit + 1)
            throw new Error('Incomplete or oversized MP4 range');
          controller.enqueue(value);
          offset += value.length;
          if (offset > limit) {
            void reader.cancel().catch(() => {});
            reader = undefined;
            failures = 0;
            if (offset > end) controller.close();
          }
          return;
        } catch (error) {
          clearTimeout(timer);
          deadline.abort();
          void reader?.cancel().catch(() => {});
          reader = undefined;
          if (connection.aborted || ++failures > 2) throw error;
          // An early seek can arrive before warmup. Do not put a fresh
          // 15-second getInfo call in front of an already usable URL.
          const pinned = entry.format;
          let fresh: Entry | null = null;
          if (entry.info) {
            fresh = await visionEntry(id, pinned).catch(() => null);
            if (!fresh || failures > 1) ytdlReadyCache.delete(id);
          } else if (!ytdlReadyCache.has(id)) {
            const fallback = warmYtdlEntry(id, pinned);
            fresh = await withTimeout(visionEntry(id, pinned).catch(() => null), 1200, null);
            if (!fresh || fresh.directUrl === entry.directUrl) fresh = await withTimeout(fallback, 1500, null);
          }
          if (!fresh && ytdlReadyCache.has(id)) fresh = await warmYtdlEntry(id, pinned);
          fresh ??= await resolveShared(id, pinned);
          if (!fresh || !sameRendition(entry.format, fresh.format)) throw error;
          // Keep a working replacement for subsequent ranges without
          // displacing an unrelated refresh or changing the byte layout.
          if (!entry.info && videoFormatCache.get(id) === entry) {
            fresh.opening = entry.opening;
            videoFormatCache.set(id, fresh);
          }
          entry = fresh;
        } finally {
          clearTimeout(timer);
        }
      }
      throw connection.reason;
    },
    cancel() { stop.abort(); return reader?.cancel().catch(() => {}); },
  });
}

// A seek often lands inside a recently played chunk. Keep up to 24 complete
// ranges (48 MiB total) across videos. Never cache a partial or cancelled body.
type Fragment = { key: string; start: number; bytes: Uint8Array<ArrayBuffer> };
const recent: Fragment[] = [];
function cacheFragment(body: ReadableStream<Uint8Array>, videoId: string, key: string, start: number, entry: Entry, length: number) {
  const bytes = new Uint8Array(length);
  let offset = 0;
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
      controller.enqueue(chunk);
    },
    flush() {
      if (offset !== length) return;
      if (!start) {
        entry.opening = bytes;
        const current = videoFormatCache.get(videoId);
        if (current && sameRendition(current.format, entry.format)) current.opening = bytes;
      } else {
        recent.unshift({ key, start, bytes });
        if (recent.length > 24) recent.pop();
      }
    },
  }));
}

export async function proxyVideoStream(videoId: string, rangeHeader: string | null | undefined, method = 'GET', signal: AbortSignal | null = null, refresh = false) {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return new Response(JSON.stringify({ error: 'invalid_video_id' }), { status: 400 });
  }

  if (signal?.aborted) {
    return new Response(null, { status: 499 });
  }

  // A refreshed URL is reused for every subsequent browser range or seek.
  const previous: Entry | undefined = videoFormatCache.get(videoId);
  const openingRequest = !rangeHeader || /^bytes=0-/i.test(rangeHeader);
  const restart = refresh && openingRequest;
  const cached = !restart && previous
    ? previous
    : await resolveShared(videoId, openingRequest ? undefined : previous?.format);
  if (signal?.aborted) return new Response(null, { status: 499 });
  if (!cached) {
    return new Response(JSON.stringify({ error: 'no_video_format' }), { status: 404 });
  }

  const total = Number(cached.format.contentLength) || 0;
  const range = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/i);
  const isRange = !!range;
  const suffix = range && !range[1] ? Number(range[2]) : 0;
  const start = suffix ? Math.max(0, total - suffix) : Number(range?.[1] || 0);
  const end = !suffix && range?.[2] ? Number(range[2]) : undefined;
  if (rangeHeader && (!range || (!range[1] && !suffix) ||
      !Number.isSafeInteger(start) || (end !== undefined && (!Number.isSafeInteger(end) || end < start)) ||
      (total > 0 && start >= total))) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + (total || '*') } });
  }
  const format = cached.format;
  const mimeType = format.mimeType?.split(';')[0] || (format.container === 'mp4' ? 'video/mp4' : 'video/webm');
  const resHeaders = new Headers();
  resHeaders.set('Content-Type', mimeType);
  resHeaders.set('Content-Disposition', 'inline');
  resHeaders.set('Accept-Ranges', 'bytes');
  resHeaders.set('Cache-Control', 'private, no-store');
  resHeaders.set('Access-Control-Allow-Origin', '*');
  resHeaders.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  resHeaders.set('Access-Control-Allow-Headers', 'Range, Content-Range, Accept-Ranges, Content-Type');
  resHeaders.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');

  const cap = start === 0 ? INITIAL_BYTES : MAX_CHUNK;
  const key = [videoId, format.itag, total].join(':');
  const hit = isRange && start && !refresh && recent.find(f =>
    f.key === key && f.start <= start && start < f.start + f.bytes.length);
  const actualEnd = hit ? Math.min(end ?? total - 1, hit.start + hit.bytes.length - 1)
    : isRange ? Math.min(total - 1, end ?? total - 1, start + cap - 1) : total - 1;
  if (isRange) {
    resHeaders.set('Content-Range', `bytes ${start}-${actualEnd}/${total || '*'}`);
    resHeaders.set('Content-Length', String(actualEnd - start + 1));
  } else {
    resHeaders.set('Content-Length', String(total));
  }

  if (method === 'HEAD') {
    return new Response(null, {
      status: isRange ? 206 : 200,
      headers: resHeaders,
    });
  }

  if (hit) {
    return new Response(hit.bytes.slice(start - hit.start, actualEnd - hit.start + 1), { status: 206, headers: resHeaders });
  }
  if (!start && cached.opening && cached.opening.length > actualEnd) {
    return new Response(cached.opening.slice(0, actualEnd + 1), { status: isRange ? 206 : 200, headers: resHeaders });
  }
  const body = rangeBody(videoId, cached, start, actualEnd, signal);
  const length = actualEnd - start + 1;
  const store = isRange && length >= INITIAL_BYTES;
  return new Response(store ? cacheFragment(body, videoId, key, start, cached, length) : body, {
    status: isRange ? 206 : 200, headers: resHeaders,
  });
}
