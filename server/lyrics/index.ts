/**
 * lyrics/ — the lyrics engine's public face.
 *
 *   GET /api/lyrics?title=&artist=&album=&duration=&videoId=&channel=&isrc=&q=[&source=][&refresh=1]
 *
 * See engine.js for how a lookup runs and providers/ for where the words come from.
 * The wire format is the client's contract (web/src/lib/types.ts: LyricsResult).
 */

import { parseDuration, parseExplicit } from '../normalize.ts';
import { normalizeIsrc } from '../match.ts';
import { toTtml } from './toTtml.ts';
import { deezerRecording, recordingCode } from '../catalog.ts';
import { withTimeout } from '../cache.ts';
import { availableSources, answers, book, BUDGET, fetchLyrics } from './engine.ts';
import { PROVIDERS } from "./providers/index.ts";

const text = (c, name) => String(c.req.query(name) || '').trim();

export function registerLyricsRoutes(app) {
  app.get('/api/lyrics', async (c) => {
    const title = text(c, 'title');
    const videoId = text(c, 'videoId');
    const isLive = text(c,'live') === '1';
    const source = isLive ? 'yt' : text(c, 'source');
    if (!title && !videoId) return c.json({ error: 'title (or videoId) required' }, 400);

    const seconds = parseDuration(c.req.query('duration'));
    const evidence = {
      title, recordingId:text(c,'recordingId'), revision:Number(text(c,'revision')) || undefined,
      edition:text(c,'edition'), subtitle:text(c,'subtitle'), language:text(c,'language'),
      explicit:parseExplicit(text(c,'explicit')), albumId:text(c,'albumId'),
      artist: text(c, 'artist'),
      album: text(c, 'album') || undefined,
      duration: seconds > 0 ? seconds : undefined,
    };
    const params = { isLive, ...evidence,
      videoId: videoId || undefined,
      channel: text(c, 'channel') || undefined,
      musicId:/^\d+$/.test(text(c,'musicId'))?text(c,'musicId'):undefined,
      isrc: isLive ? undefined : normalizeIsrc(text(c,'isrc')) || await withTimeout(recordingCode(text(c,'catalogId'), evidence),700,null) || undefined,
      q: text(c, 'q') || undefined,
    };
    try {
      const recording = !isLive && !params.isrc && await withTimeout(deezerRecording(evidence).catch(() => null), 350, null);
      if (recording?.isrc) params.isrc = recording.isrc;
      const result = await withTimeout(
        fetchLyrics(params, { refresh: c.req.query('refresh') === '1', forceSource: source || null }),
        BUDGET.response,
        null,
      );
      const out = { ...(result || { status: 'none', alternates: [], negative: true, ...(source && { reason: 'source', source }) }),
        isrc: params.isrc,
        providers:(isLive?PROVIDERS.filter(p=>p.id==="yt"):PROVIDERS).map(p=>({id:p.id,label:p.label,configured:p.id!=="musixmatch"||!!process.env.MUSIXMATCH_API_KEY})),
        available: isLive ? (result ? [{ id:'yt', label: result.primary.source, sync:'line' }] : []) : availableSources(params) };
      // A named provider with nothing for this song is not the same as no provider having anything:
      // the panel says so and offers the engine's best answer instead of an empty column.
      if(text(c,'format')==='ttml'){
        if(!out?.primary) return c.body(null,204);
        return c.body(toTtml(out.primary),200,{'Content-Type':'application/ttml+xml; charset=utf-8'});
      }
      if(out?.primary?.isSynced) return c.json({...out,ttml:toTtml(out.primary)});
      return c.json(out);
    } catch (err) {
      console.error('[lyrics] route error:', err.message);
      return c.json({ error: 'lyrics_failed' }, 500);
    }
  });
}

/** Caches worth keeping across restarts (see persistCaches). */
export const lyricsPersist = () => ({ lyrics: answers.cache, lyricSheets: book });
