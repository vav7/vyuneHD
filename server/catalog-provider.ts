import { AsyncResolver, safeFetch, sleep, TTLCache, withTimeout } from './cache.ts';

// Cache provider evidence separately. A failed refresh must not replace usable
// rows, and an expired negative answer must never be a stale fallback.
const cache = new TTLCache<any[]>({ max: 500 });
const provider = new AsyncResolver(cache, { ttl: 300_000, staleFor: 1_800_000 });

async function read(url: string, field: 'data' | 'results', adapt: (row: any) => unknown) {
  const signal = AbortSignal.timeout(7500);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await sleep(75);
    if (signal.aborted) break;
    const response = await safeFetch(url, { signal });
    if (!response?.ok) {
      if (response && response.status < 500 && ![408, 429].includes(response.status)) break;
      continue;
    }
    const body = await response.json().catch(() => null);
    const list = body?.[field];
    if (body?.error || !Array.isArray(list)) continue;
    if (!list.length) {
      if (Number(body.total ?? body.resultCount) > 0) continue;
      return [];
    }
    const valid: unknown[] = [];
    for (const row of list) {
      try {
        const value = adapt(row);
        if (value) valid.push(value);
      } catch { /* Ignore a malformed sibling without dropping valid rows. */ }
    }
    if (valid.length) return valid;
  }
  return null;
}

export async function searchProvider(url: string, field: 'data' | 'results', adapt: (row: any) => unknown) {
  const previous = cache.peek(url);
  if (previous?.stale && !previous.val.length) cache.delete(url);
  const stale = Boolean(previous?.stale && previous.val.length);
  const rows = await provider.resolve(url, async () => {
    const result = await withTimeout(read(url, field, adapt), 7550, null);
    return stale && !result?.length ? null : result;
  }, rows => rows.length ? 300_000 : 8_000) as any[] | null;
  return { rows: rows || [], stale, failed: !rows };
}
