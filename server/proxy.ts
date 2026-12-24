/**
 * proxy.ts — CORS-proof media & image proxies.
 *
 * Why: <img>/<audio> tags don't need CORS, but Web Audio analysis (visualizer),
 * canvas work, and some browsers' strict modes do — and a few CDNs flake on
 * hotlinking. These proxies make every upstream asset same-origin:
 *
 *   GET /api/img?url=…    → cached image passthrough (7-day browser cache)
 *   GET /api/media?url=…  → Range-capable audio passthrough (seek works)
 *
 * Hard host allowlists — never an open proxy.
 */

import { TTLCache,AsyncResolver,UA } from './cache.ts';
import { resilientFetch, mediaHeaders } from './network.ts';

/**
 * Image hosts, as exact names and as suffixes.
 *
 * The suffix rule matters: Google's image CDN answers under a family of
 * host names — lh3, yt3, yt4, yt5, yt6 .googleusercontent.com, and the
 * .ggpht.com family. A playlist's picture comes from yt3.googleusercontent
 * and a search row's from lh3, so an exact list left half the artwork
 * unproxied — and the canvas read of an unproxied picture fails, which is
 * why the backdrop stayed flat grey for those tracks.
 *
 * Apple's is the same story: the artist hero, the title logo and the motion
 * preview come from is1-ssl through is5-ssl .mzstatic.com, so the family is
 * matched by suffix rather than listed one host at a time.
 */
const IMG_HOSTS = new Set([
  'i.ytimg.com',
  'c.saavncdn.com',
  'aac.saavncdn.com',
  'is1-ssl.mzstatic.com',
  'e-cdns-images.dzcdn.net',
  'cdn-images.dzcdn.net',
  'music.youtube.com',
  'www.youtube.com',
  // The Cover Art Archive serves release art from archive.org's item hosts.
  // A sleeve chosen from MusicBrainz has to be readable by the browser, and
  // the canvas read that colours the page fails on an unproxied picture.
  'coverartarchive.org',
]);

const IMG_HOST_SUFFIX = /\.(?:googleusercontent\.com|ggpht\.com|mzstatic\.com|archive\.org)$/;

const MEDIA_HOST_RE = /(^|\.)(googlevideo\.com|saavncdn\.com|youtube\.com)$/;

/** Parse the single byte range requested by an audio element. */
function parseByteRange(value) {
  const match = String(value || '').match(/^bytes=(\d+)-(\d*)$/i);
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : null;
  if (!Number.isSafeInteger(start) || start < 0 || (end !== null && (!Number.isSafeInteger(end) || end < start))) return null;
  return { start, end };
}

function allowed(urlStr, mode) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase();
    if (mode === 'img') {
      return IMG_HOSTS.has(host) || IMG_HOST_SUFFIX.test(host) ? u : null;
    }
    return MEDIA_HOST_RE.test(host) ? u : null;
  } catch {
    return null;
  }
}

export function registerProxies(app) {
  /* ------------------------------- images ------------------------------- */
  app.get('/api/img', async (c) => {
    const u = allowed(String(c.req.query('url') || ''), 'img');
    if (!u) return c.json({ error: 'host not allowed' }, 403);
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      const up = await resilientFetch(u, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
      clearTimeout(t);
      if (!up.ok || !up.body) return c.body(null, up.status || 502);
      return new Response(up.body, {
        status: 200,
        headers: {
          'Content-Type': up.headers.get('content-type') || 'image/jpeg',
          'Cache-Control': 'public, max-age=604800, immutable',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch {
      return c.body(null, 502);
    }
  });

  /* ------------------------------- media ------------------------------- */
  app.get('/api/media', async (c) => {
    return streamMedia(c, c.req.query('url'), c.req.query('size'));
  });
}

const MAX_CACHED_AUDIO_BYTES = 16 * 1024 * 1024;
const MAX_CACHED_AUDIO_TRACKS = 16;
const SMALL_RANGE = 1024 * 1024;
const limitedUrls = new TTLCache<boolean>({ max: 64, ttl: 30 * 60_000 });
const audioTrackCache = new Map();


function getCachedAudio(url) {
  const hit = audioTrackCache.get(url);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    audioTrackCache.delete(url);
    return null;
  }
  // Refresh LRU order
  audioTrackCache.delete(url);
  audioTrackCache.set(url, hit);
  return hit;
}

function setCachedAudio(url, buf, contentType) {
  if (!buf?.byteLength || buf.byteLength > MAX_CACHED_AUDIO_BYTES) return;
  if (audioTrackCache.size >= MAX_CACHED_AUDIO_TRACKS && !audioTrackCache.has(url)) {
    audioTrackCache.delete(audioTrackCache.keys().next().value);
  }
  audioTrackCache.set(url, { buf, contentType, expiresAt: Date.now() + 2 * 3600_000 });
}

// Cache only complete, bounded responses as they stream to the listener.
// Keep a separate, bounded opening for replay if the listener skips early.
function cacheCompleteAudio(body: ReadableStream<Uint8Array>, url: string, contentType: string,
  length: number, prefix?: Uint8Array) {
  const bytes = new Uint8Array(length);
  if (prefix) bytes.set(prefix);
  let offset = prefix?.byteLength ?? 0;
  let nextOpening = 64 * 1024;
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      if (offset + chunk.byteLength <= length) bytes.set(chunk, offset);
      offset += chunk.byteLength;
      if (!prefix && offset >= nextOpening && offset < length && nextOpening <= 262144) {
        const end = Math.min(offset, 262144);
        openings.cache.set(url, { buf: bytes.slice(0, end), total: length, mime: contentType });
        nextOpening = end * 2;
      }
      controller.enqueue(chunk);
    },
    flush() {
      if (offset === length) setCachedAudio(url, bytes, contentType);
    },
  }));
}

/**
 * Universal Byte-Range Media Streaming Engine.
 * Streams audio and high-definition video directly to HTML5 media elements.
 * Features:
 * - Whole-track audio RAM LRU cache (0ms seeking, prevents mid-song stalls)
 * - Proper byte-range slicing (HTTP 206)
 * - 'Content-Disposition: inline' to prevent download manager (IDM) interception
 * - Upstream Google Video 403 header recovery + AbortSignal cleanup
 */
const openings=new AsyncResolver(new TTLCache({max:16,ttl:14400000}),{ttl:14400000});
export function warmOpening(stream,load) {
  return openings.resolve(new URL(stream.url).href,async()=>{
    const response=await load();
    const match=response.headers.get('content-range')?.match(/^bytes 0-(\d+)\/(\d+)$/);
    if(response.status!==206 || !match || Number(match[1])>=262144 || Number(match[1])>=Number(match[2]) ||
        (stream.contentLength > 0 && Number(match[2]) !== stream.contentLength)){
      await response.body?.cancel();return null;
    }
    const buf=new Uint8Array(await response.arrayBuffer());
    if(buf.length!==Number(match[1])+1)return null;
    return {buf,total:Number(match[2]),mime:response.headers.get('content-type')};
  });
}
export async function streamMedia(c, rawUrl, declaredSize = null) {
  const u = allowed(String(rawUrl || ''), 'media');
  if (!u) return c.json({ error: 'host not allowed' }, 403);
  const signal = c.req.raw?.signal || null;
  if (signal?.aborted) return c.body(null, 499);

  try {
    const isYouTube = /\.googlevideo\.com$/i.test(u.hostname);
    const isSaavn = /\.saavncdn\.com$/i.test(u.hostname);

    const sizeParam = Number(declaredSize ?? c.req.query('size'));
    const totalSize = Number.isSafeInteger(sizeParam) && sizeParam > 0 ? sizeParam : null;
    const range = c.req.header('range') || 'bytes=0-';
    const requested = parseByteRange(range);
    if (range && !requested) return c.body(null, 416);

    const isAudioRequest = isSaavn || /mime=audio/i.test(u.href) || (totalSize !== null && totalSize <= MAX_CACHED_AUDIO_BYTES);

    // 1) Serve from whole-track RAM cache if already downloaded (0ms seek & zero mid-song stalls)
    const cached = getCachedAudio(u.href);
    const opening = !cached && openings.cache.get(u.href);
    if (totalSize && ((cached && cached.buf.byteLength !== totalSize) || (opening && opening.total !== totalSize))) {
      return c.body(null, 502);
    }
    const canServeOpening = opening && requested.start < opening.buf.length &&
      (opening.buf.length >= 262144 || (requested.end !== null && requested.end < opening.buf.length));
    if (canServeOpening) {
      const end = Math.min(requested.end ?? Infinity, opening.buf.length - 1);
      return new Response(opening.buf.slice(requested.start, end + 1), {
        status: 206,
        headers: {
          'Content-Type': opening.mime || 'audio/mp4',
          'Content-Length': String(end - requested.start + 1),
          'Accept-Ranges': 'bytes',
          'Content-Range': 'bytes ' + requested.start + '-' + end + '/' + opening.total,
          'Cache-Control': 'no-store',
          'Content-Disposition': 'inline',
        },
      });
    }
    if (cached) {
      const total = cached.buf.byteLength;
      const start = requested?.start ?? 0;
      if (start >= total) {
        c.header('Content-Range', `bytes */${total}`);
        return c.body(null, 416);
      }
      const end = requested?.end !== null && requested?.end !== undefined
        ? Math.min(requested.end, total - 1)
        : total - 1;
      const slice = range ? cached.buf.subarray(start, end + 1) : cached.buf;
      const headers = {
        'Content-Type': cached.contentType || 'audio/mp4',
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Content-Disposition': 'inline',
        'Cache-Control': 'no-store',
        'Content-Length': String(slice.byteLength),
      };
      if (range) {
        headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
        return new Response(slice, { status: 206, headers });
      }
      return new Response(slice, { status: 200, headers });
    }

    const headers: Record<string, string> = { 'User-Agent': UA };
    const finalUrl = new URL(u.href);
    let youtubeRange = null;

    if (isYouTube) {
      const start = requested?.start ?? 0;
      if (totalSize !== null && start >= totalSize) {
        c.header('Content-Range', `bytes */${totalSize}`);
        return c.body(null, 416);
      }
      youtubeRange = { start, totalSize, requested };
      Object.assign(headers, mediaHeaders(finalUrl));

      // Use one bounded request for normal-length songs so WebM index reads
      // do not have to race a second connection to the CDN.
      if (range) {
        if (requested?.end === null) {
          const chunkEnd = totalSize !== null ? Math.min(start + MAX_CACHED_AUDIO_BYTES - 1, totalSize - 1) : start + 1048575;
          headers.Range = `bytes=${start}-${chunkEnd}`;
        } else {
          headers.Range = range;
        }
      }
    } else if (isSaavn && range) {
      headers.Range = range;
    }

    const smallEnd = Math.min(requested.start + SMALL_RANGE - 1, requested.end ?? Infinity,
      totalSize ? totalSize - 1 : Infinity);
    const smallRange = 'bytes=' + requested.start + '-' + smallEnd;
    if (isYouTube && limitedUrls.get(u.href)) headers.Range = smallRange;
    let up = await resilientFetch(finalUrl.href, { headers, signal });

    // If upstream rejects with 403/401 (e.g. Google Video header mismatch), retry immediately with clean minimal headers
    if (isYouTube && !up.ok && (up.status === 403 || up.status === 401)) {
      const cleanHeaders: Record<string, string> = { 'User-Agent': UA };
      if (headers.Range) cleanHeaders.Range = headers.Range;
      await up.body?.cancel();
      up = await resilientFetch(finalUrl.href, { headers: cleanHeaders, signal });
      // Some audio CDNs accept the opening but reject a multi-MiB read.
      // Keep the same signed rendition and offset for every subsequent seek.
      if ((up.status === 401 || up.status === 403) && isAudioRequest &&
          parseByteRange(headers.Range)?.end > smallEnd) {
        await up.body?.cancel();
        headers.Range = smallRange;
        up = await resilientFetch(finalUrl.href, { headers, signal });
        if (up.status === 206) limitedUrls.set(u.href, true);
      }
    }

    // An upstream that refuses the range is answered once more without one
    if (!up.ok && up.status !== 206 && range && !isYouTube) {
      await up.body?.cancel();
      up = await resilientFetch(u.href, { headers: { 'User-Agent': UA }, signal });
    }
    if (!up.ok) { await up.body?.cancel(); return c.body(null, up.status || 502); }
    if (isYouTube && range && up.status === 200 && youtubeRange?.start > 0) {
      await up.body?.cancel();
      return c.body(null, 502);
    }

    const defaultType = finalUrl.searchParams.get('mime') || (isYouTube && finalUrl.href.includes('mime=video') ? 'video/mp4' : 'audio/mpeg');
    const contentType = up.headers.get('content-type') || defaultType;

    const out = {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Content-Disposition': 'inline',
      'Cache-Control': 'no-store',
    };
    const len = up.headers.get('content-length');
    if (len) out['Content-Length'] = len;
    const cr = up.headers.get('content-range');
    if (cr) out['Content-Range'] = cr;
    else if (youtubeRange && up.status === 206 && youtubeRange.totalSize !== null) {
      const bodyLength = Number(len);
      const end =
        Number.isSafeInteger(bodyLength) && bodyLength > 0
          ? youtubeRange.start + bodyLength - 1
          : (youtubeRange.requested?.end ?? youtubeRange.totalSize - 1);
      out['Content-Range'] = `bytes ${youtubeRange.start}-${Math.min(end, youtubeRange.totalSize - 1)}/${youtubeRange.totalSize}`;
    }

    if(up.status===200 && requested.start>0){await up.body?.cancel();return c.body(null,502)}
    if (up.status === 200 && totalSize && Number(len) > 0 && Number(len) !== totalSize) {
      await up.body?.cancel();
      return c.body(null, 502);
    }
    if(up.status===200 && Number(len)>0){
      const end=Math.min(requested.end??Infinity,Number(len)-1);
      out['Content-Range']='bytes 0-'+end+'/'+len;
      out['Content-Length']=String(end+1);
      if(end+1<Number(len)){
        let left=end+1;
        const limited=up.body.pipeThrough(new TransformStream({transform(chunk,controller){
          const part=chunk.subarray(0,left);controller.enqueue(part);left-=part.length;if(!left)controller.terminate();
        }}));
        return new Response(limited,{status:206,headers:out});
      }
    }
    const bounds=out['Content-Range']?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
    const endLimit = parseByteRange(headers.Range)?.end ?? requested.end ?? Infinity;
    if (!bounds || +bounds[1] !== requested.start || +bounds[2] >= +bounds[3] || +bounds[2] < +bounds[1] ||
        +bounds[2] > endLimit || (totalSize && +bounds[3] !== totalSize) ||
        (up.status === 206 && len !== null && Number(len) !== +bounds[2] - requested.start + 1)) {
      await up.body?.cancel();return c.body(null,502);
    }
    out['Content-Length']=String(+bounds[2]-requested.start+1);
    // A hover may have supplied the opening from RAM. Join only a contiguous
    // tail for the same signed URL, with a matching total and no missing bytes.
    const total = Number(bounds[3]);
    const prefix = opening?.total === total && opening.buf.length === requested.start
      ? opening.buf : undefined;
    const complete = (requested.start === 0 || prefix) && Number(bounds[2]) + 1 === total;
    const body = isAudioRequest && complete && up.body && total <= MAX_CACHED_AUDIO_BYTES
      ? cacheCompleteAudio(up.body, u.href, contentType, total, prefix) : up.body;
    return new Response(body, { status: 206, headers: out });
  } catch (err) {
    if (signal?.aborted) return c.body(null, 499);
    return c.body(null, 502);
  }
}
