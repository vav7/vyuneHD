import { lyricsfile } from './lrclib.js';
import { parsePayload } from '../parse/envelope.js';
export default {
  id: 'lrcmux',
  label: 'LRCMux',
  async run(ctx, io) {
    const params = new URLSearchParams({ title: ctx.title, artist: (ctx.primaryArtist || ctx.artist), format: 'lyricsfile' });
    if (ctx.isrc) params.set('isrc', ctx.isrc);
    const data = await io.text('https://api.lrcmux.dev/get?' + params);
    if (!data) return null;
    const lines = lyricsfile(data);
    return lines.length ? { lines } : parsePayload(data);
  },
};
