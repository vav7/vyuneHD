import { setTimeout as wait } from 'node:timers/promises';
import { UA } from './cache.ts';

const transient = /ECONNRESET|ETIMEDOUT|EPIPE|UND_ERR_SOCKET|socket.*(?:closed|hang up)|connection.*closed unexpectedly/i;

async function retryFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const signal = init.signal ?? request?.signal;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      // Keep a replayable copy of InnerTube's POST body.
      return await fetch(request ? request.clone() : input, init);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      const cause = err.cause as NodeJS.ErrnoException | undefined;
      if (attempt >= 2 || signal?.aborted || init.body instanceof ReadableStream ||
          !transient.test([err.code, err.message, cause?.code, cause?.message].join(' '))) throw error;
      await wait(150 * (attempt + 1), undefined, { signal });
      const headers = new Headers(init.headers ?? request?.headers);
      headers.set('Connection', 'close');
      init = { ...init, headers };
    }
  }
}

export const resilientFetch = Object.assign(retryFetch, { preconnect: fetch.preconnect });

export const visionUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const clients = new Map([
  ['VISIONOS', ['82', visionUA]],
  ['ANDROID_VR', ['28', 'Mozilla/5.0 (Linux; Android 12; Quest 3) OculusBrowser/33.0 Mobile VR Safari/537.36']],
  ['TV_EMBEDDED', ['85', 'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.0) AppleWebKit/538.1 Safari/538.1']],
  ['IOS', ['5', 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)']],
  ['ANDROID', ['3', 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip']],
  ['WEB', ['1', UA]], ['MWEB', ['2', UA]], ['WEB_REMIX', ['67', UA]],
]);

export function mediaHeaders(url: URL, fallback = ''): Record<string, string> {
  const name = (url.searchParams.get('c') || fallback).toUpperCase();
  const version = url.searchParams.get('cver');
  const [id, agent] = clients.get(name) ?? ['', UA];
  const headers: Record<string, string> = { 'User-Agent': agent };
  if (id) headers['X-YouTube-Client-Name'] = id;
  if (version) headers['X-YouTube-Client-Version'] = version;
  if (['WEB', 'MWEB', 'WEB_REMIX'].includes(name)) {
    const origin = name === 'WEB_REMIX' ? 'https://music.youtube.com' : name === 'MWEB' ? 'https://m.youtube.com' : 'https://www.youtube.com';
    Object.assign(headers, { Origin: origin, Referer: origin + '/', 'X-Origin': origin });
  }
  return headers;
}
