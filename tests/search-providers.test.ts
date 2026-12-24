import { test, expect } from 'bun:test';
import { catalog } from '../server/catalog.ts';

async function mock(reply: (url: string) => Response | Promise<Response>, run: () => Promise<void>) {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = Object.assign(async (url: RequestInfo | URL) => reply(String(url)), {
      preconnect: original.preconnect,
    });
    await run();
  } finally {
    globalThis.fetch = original;
  }
}

const song = { kind: 'song', artistName: 'Marina', trackName: 'September Skies', trackId: 833124, trackTimeMillis: 184000 };

test('concurrent requests share transient retries and tolerate bad neighbors and inconsistent totals', async () => {
  let apple = 0, deezer = 0;
  await mock(url => {
    if (url.includes('itunes')) {
      if (++apple === 1) return new Response('', { status: 503 });
      return Response.json({ results: [null, {wrapperType:'collection', collectionId:42, releaseDate:42}, song] });
    }
    if (url.includes('search/track')) {
      deezer++;
      return Response.json({ total: 17, data: [] });
    }
    return Response.json({ data: {} });
  }, async () => {
    const answers = await Promise.all([catalog(song.trackName), catalog(song.trackName,'suggest')]);
    expect(apple).toBe(2);
    expect(deezer).toBe(2);
    for (const answer of answers) {
      expect(answer?.partial).toBe(true);
      expect(answer?.rows[0].track.id).toBe('apple:833124');
    }
  });
});

test('invalid providers signal failure without poisoning retry, stale success survives outage', async () => {
  const title = 'Copper Sunrise';
  let enabled = false;
  const now = Date.now;
  try {
    await mock(url => enabled
      ? Response.json(url.includes('itunes') ? {results:[{...song, trackName:title, trackId:833125}]} : {data:[]})
      : Response.json({error:{message:'offline'}}),
    async () => {
      expect(await catalog(title)).toBeNull();
      enabled = true;
      const fresh = await catalog(title);
      expect(fresh?.stale).toBe(false);
      expect(fresh?.rows[0].track.id).toBe('apple:833125');
      Date.now = () => now() + 11 * 60_000;
      enabled = false;
      const stale = await catalog(title);
      expect(stale?.stale).toBe(true);
      expect(stale?.rows[0].track.id).toBe('apple:833125');
    });
  } finally { Date.now = now; }
});

test('a stalled sibling cannot hold a usable catalog response', async () => {
  const title = 'First Light';
  await mock(url => url.includes('itunes')
    ? Response.json({results:[{...song, trackName:title, trackId:833126}]})
    : new Promise<Response>(() => {}), async () => {
    const start = Date.now();
    const result = await catalog(title);
    expect(Date.now() - start).toBeLessThan(1800);
    expect(result?.rows[0].track.title).toBe(title);
    expect(result?.partial).toBe(true);
  });
});
