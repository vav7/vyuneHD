import { makeLine, syl } from '../model.ts';
import { parseLrc } from '../parse/lrc.ts';
export function richsync(body) {
  return JSON.parse(body).flatMap((row) => {
    const endtime = Math.round(row.te * 1000);
    const text = row.l.map((w, i) =>
      syl(
        w.c,
        Math.round((row.ts + w.o) * 1000),
        row.l[i + 1] ? Math.round((row.ts + row.l[i + 1].o) * 1000) : endtime,
        { part: true },
      ),
    );
    return text.length
      ? [makeLine({ text, timestamp: Math.round(row.ts * 1000), endtime, isWordSynced: true })]
      : [];
  });
}
export default {
  id: 'musixmatch',
  label: 'Musixmatch',
  needsRecording: true,
  async run(ctx, io) {
    const apikey = process.env.MUSIXMATCH_API_KEY;
    if (!apikey) return null;
    async function call(method, params) {
      const result = await io.json(
        'https://api.musixmatch.com/ws/1.1/' +
          method +
          '?' +
          new URLSearchParams({ ...params, apikey, format: 'json' }),
      );
      return result?.message?.body;
    }
    const query: Record<string, string> = { q_track: ctx.title, q_artist: ctx.primaryArtist || ctx.artist };
    if (ctx.isrc) query.track_isrc = ctx.isrc;
    const hit = (await call('matcher.track.get', query))?.track;
    if (!hit?.track_id) return null;
    const id = { track_id: hit.track_id };
    const raw = (await call('track.richsync.get', id))?.richsync?.richsync_body;
    const words = raw ? richsync(raw) : [];
    const lines = words.length
      ? words
      : parseLrc(
          (await call('track.subtitle.get', { ...id, subtitle_format: 'lrc' }))?.subtitle?.subtitle_body ||
            '',
        );
    return lines.length ? { lines, meta: { title: hit.track_name, artist: hit.artist_name } } : null;
  },
};
