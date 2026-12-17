import { parseKrc } from '../parse/karaoke.ts';
import { parseLrc } from '../parse/lrc.ts';
import { isThisSong } from '../verify.ts';
export default {
  id: 'soda',
  label: 'Soda / Luna',
  async run(ctx, io) {
    const q = new URLSearchParams({
      q: ctx.title + ' ' + (ctx.primaryArtist || ctx.artist),
      aid: '386088',
      app_name: 'luna',
      version_code: '100198030',
      package: 'com.luna.music',
      count: '20',
      cursor: '0',
    });
    const raw = await io.text('https://api.qishui.com/luna/search/track?' + q, {
      headers: { 'User-Agent': 'com.luna.music/100198030 (Linux; Android 15)' },
    });
    if (!raw) return null;
    const hits = JSON.parse(raw.replace(/"id"\s*:\s*(\d{15,})/g, '"id":"$1"')).result_groups;
    const t = hits
      ?.flatMap((g) => g.data || [])
      .map((d) => d.entity?.track)
      .find(
        (t) =>
          t &&
          isThisSong(
            {
              title: t.name,
              artist: t.artists.map((a) => a.name).join(', '),
              durationSec: t.duration / 1000,
            },
            ctx,
          ),
      );
    if (!t) return null;
    const result = await io.json(
      'https://beta-luna.douyin.com/luna/h5/seo_track?device_platform=web&track_id=' +
        encodeURIComponent(t.id),
    );
    const content = result?.lyric?.content || '';
    const words = parseKrc(content, ctx.title);
    const lines = words.length ? words : parseLrc(content);
    return lines.length ? { lines } : null;
  },
};
