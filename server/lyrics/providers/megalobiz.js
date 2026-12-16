import { parseLrc } from '../parse/lrc.js';
import { normKey } from '../../normalize.js';
export default {
  id: 'megalobiz',
  label: 'Megalobiz',
  async run(ctx, io) {
    const base = 'https://www.megalobiz.com';
    const html = await io.text(
      base + '/search/all?qry=' + encodeURIComponent(ctx.title + ' ' + (ctx.primaryArtist || ctx.artist)),
    );
    const path = [...(html || '').matchAll(/href=["'](\/lrc\/maker\/[^"']+)["']/gi)]
      .map((m) => m[1])
      .find((p) => {
        const name = normKey(decodeURIComponent(p));
        return name.includes(normKey(ctx.title)) && name.includes(normKey(ctx.primaryArtist || ctx.artist));
      });
    if (!path) return null;
    const page = await io.text(base + path);
    const lrc = page?.match(/<span[^>]+id=["']lrc_\d+_lyrics["'][^>]*>([\s\S]*?)<\/span>/i)?.[1];
    if (!lrc) return null;
    const lines = parseLrc(
      lrc
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replaceAll('&amp;', '&')
        .replaceAll('&#039;', "'"),
    );
    return lines.length ? { lines } : null;
  },
};
