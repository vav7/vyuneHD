import { Ytdl, createPoTokenProvider } from '@distube/ytdl-core';

let ytdlPromise = null;
export async function getYtdl() {
  if (!ytdlPromise) {
    ytdlPromise = (async () => {
      try {
        const getPoToken = await createPoTokenProvider();
        return new Ytdl({ getPoToken });
      } catch (err) {
        console.warn('[videoStream] createPoTokenProvider fallback to default:', err?.message || err);
        return new Ytdl();
      }
    })();
  }
  return ytdlPromise;
}

const videoFormatCache = new Map();
const resolving = new Map();
const INITIAL_BYTES = 256 * 1024;

// Each format-cache entry owns at most one opening fragment (16 entries, 4 MiB).
// Forward each chunk immediately. Never cache an incomplete or cancelled range.
function cacheOpening(body, entry, length) {
  const buffer = new Uint8Array(length);
  let offset = 0;
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      if (offset + chunk.byteLength <= length) buffer.set(chunk, offset);
      offset += chunk.byteLength;
      controller.enqueue(chunk);
    },
    flush() {
      if (offset === length) entry.opening = buffer;
    },
  }));
}
function remember(cache, id, entry) {
  // Bound memory for long listening sessions.
  if (!cache.has(id) && cache.size >= 16) cache.delete(cache.keys().next().value);
  cache.set(id, entry);
}
function sameRendition(left, right) {
  return left?.itag && Number(left.itag) === Number(right?.itag) && left.contentLength &&
    Number(left.contentLength) === Number(right?.contentLength);
}
function pickBestVideoFormat(videoFormats) {
  videoFormats = videoFormats.filter(f => Number(f.contentLength) > 0 && f.height >= 360 && f.height <= 1080 &&
    /mp4|avc1|h264/i.test(f.mimeType || f.container || f.codecs || ''));
  if (!videoFormats?.length) return null;
  const isAv1 = (f) => /av01/i.test(f.codecs || f.mimeType || '');
  const nonAv1 = videoFormats.some((f) => !isAv1(f) && (f.height || 0) >= 480)
    ? videoFormats.filter((f) => !isAv1(f))
    : videoFormats;
  const hd = nonAv1.filter((f) => (f.height || 0) <= 1080 && (f.height || 0) >= 480);
  const pool = hd.length > 0 ? hd : nonAv1;

  return [...pool].sort((a, b) => {
    const avcA = /avc1|h264/i.test(a.codecs || a.mimeType || '');
    const avcB = /avc1|h264/i.test(b.codecs || b.mimeType || '');
    if (avcA !== avcB) return avcA ? -1 : 1;
    const hA = Math.min(a.height || 0, 1080);
    const hB = Math.min(b.height || 0, 1080);
    if (hA !== hB) return hB - hA;
    const mp4A = /mp4/i.test(a.container || a.mimeType || '');
    const mp4B = /mp4/i.test(b.container || b.mimeType || '');
    if (mp4A !== mp4B) return mp4A ? -1 : 1;
    return (b.bitrate || 0) - (a.bitrate || 0);
  })[0];
}

async function resolveIosFastEntry(videoId, pinned) {
  try {
    const { getYT } = await import('./yt.js');
    const yt = await getYT();
    const raw = await Promise.race([
      yt.actions.execute('/player', { videoId, client: 'IOS' }),
      new Promise((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    const adaptive = raw?.data?.streamingData?.adaptiveFormats || [];
    const videos = adaptive.filter((f) => f.mimeType?.includes('video') && f.url);
    const chosen = pinned ? videos.find(f => sameRendition(f, pinned)) : pickBestVideoFormat(videos);
    if (!chosen?.url) return null;
    return {
      directUrl: chosen.url,
      format: {
        itag: chosen.itag,
        mimeType: chosen.mimeType,
        container: /webm/i.test(chosen.mimeType || '') ? 'webm' : 'mp4',
        contentLength: chosen.contentLength || null,
      },
      expiresAt: Date.now() + 3 * 3600_000,
    };
  } catch {
    return null;
  }
}

// Resolve before serving the MP4 header. Never change encodings inside a response.
async function resolveEntry(videoId, pinned) {
  try {
    const ytdl = await getYtdl();
    const info = await ytdl.getInfo(`https://www.youtube.com/watch?v=${videoId}`, { signal: AbortSignal.timeout(7000) });
    const formats = info.formats.filter(f => f.hasVideo && f.container === 'mp4' && f.url && !f.isHLS && !f.isDashMPD);
    const format = pinned ? formats.find(f => sameRendition(f, pinned)) : pickBestVideoFormat(formats);
    if (format) return { format, directUrl: format.url, expiresAt: Date.now() + 3 * 3600_000 };
  } catch (error) {
    console.warn('[videoStream] MP4 lookup failed', videoId, error.message);
  }
  return resolveIosFastEntry(videoId, pinned);
}

function resolveShared(videoId, pinned, ios = false) {
  const key = [videoId, pinned?.itag, pinned?.contentLength, ios].join(':');
  if (resolving.has(key)) return resolving.get(key);
  const lookup = ios ? resolveIosFastEntry : resolveEntry;
  const task = lookup(videoId, pinned).then(entry => {
    if (entry && (!pinned || sameRendition(videoFormatCache.get(videoId)?.format, pinned)))
      remember(videoFormatCache, videoId, entry);
    return entry;
  }).finally(() => resolving.delete(key));
  resolving.set(key, task);
  return task;
}

// Stream with backpressure. Even after headers have gone out, a dropped CDN
// connection can be replaced at the exact next offset without resetting video.
function rangeBody(videoId, entry, start, end, signal) {
  const stop = new AbortController();
  const connection = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  const total = Number(entry.format.contentLength);
  let offset = start, failures = 0, reader, deadline;
  return new ReadableStream({
    start(controller) {
      // Browser media elements request bytes=0- even after our explicit prefetch.
      if (start === 0 && entry.opening && entry.opening.length <= end) {
        controller.enqueue(entry.opening.slice());
        offset = entry.opening.length;
      }
    },
    async pull(controller) {
      while (!connection.aborted) {
        const timer = setTimeout(() => deadline?.abort(), 8000);
        try {
          if (!reader) {
            deadline = new AbortController();
            const up = await fetch(entry.directUrl, {
              headers: { Range: 'bytes=' + offset + '-' + end },
              signal: AbortSignal.any([connection, deadline.signal]),
            });
            const expected = 'bytes ' + offset + '-' + end + '/' + total;
            const length = up.headers.get('content-length');
            if (up.status !== 206 || !up.body || up.headers.get('content-range') !== expected ||
                (length !== null && Number(length) !== end - offset + 1)) {
              await up.body?.cancel();
              throw new Error('Invalid upstream range: ' + up.status);
            }
            reader = up.body.getReader();
          }
          const { value, done } = await reader.read();
          if (done || !value?.length || offset + value.length > end + 1)
            throw new Error('Incomplete or oversized MP4 range');
          controller.enqueue(value);
          offset += value.length;
          if (offset === end + 1) {
            controller.close();
            void reader.cancel().catch(() => {});
          }
          return;
        } catch (error) {
          deadline?.abort();
          reader = null;
          if (connection.aborted || ++failures > 2) throw error;
          clearTimeout(timer);
          const fresh = await resolveShared(videoId, entry.format, failures === 1);
          if (fresh) entry = fresh;
        } finally {
          clearTimeout(timer);
        }
      }
      throw connection.reason;
    },
    cancel() { stop.abort(); },
  });
}

export async function proxyVideoStream(videoId, rangeHeader, method = 'GET', signal = null, refresh = false) {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return new Response(JSON.stringify({ error: 'invalid_video_id' }), { status: 400 });
  }

  if (signal?.aborted) {
    return new Response(null, { status: 499 });
  }

  // A refreshed URL is reused for every subsequent browser range or seek.
  const previous = videoFormatCache.get(videoId);
  const openingRequest = !rangeHeader || /^bytes=0-/i.test(rangeHeader);
  const restart = refresh && openingRequest;
  const cached = !restart && previous?.expiresAt > Date.now()
    ? previous
    : await resolveShared(videoId, openingRequest ? null : previous?.format);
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

  const actualEnd = Math.min(total - 1, end ?? total - 1);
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

  if (!start && cached.opening?.length > actualEnd) {
    return new Response(cached.opening.slice(0, actualEnd + 1), { status: isRange ? 206 : 200, headers: resHeaders });
  }
  const response = (body) => {
    const opening = isRange && !start && actualEnd === Math.min(total, INITIAL_BYTES) - 1;
    return new Response(opening ? cacheOpening(body, cached, actualEnd + 1) : body, {
      status: isRange ? 206 : 200,
      headers: resHeaders,
    });
  };

  return response(rangeBody(videoId, cached, start, actualEnd, signal));
}
