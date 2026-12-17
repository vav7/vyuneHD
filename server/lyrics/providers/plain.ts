/** Last-resort text is selectable as Plain and never advertised as timed. */

import * as yt from '../../yt.ts';
import { parsePlain } from '../parse/lrc.ts';
import { lookupLrclib } from './lrclib.ts';

async function words(ctx, io) {
  const lr = await lookupLrclib(ctx, io).catch(() => null);
  if (lr && !lr.synced) return { lines: lr.lines, label: 'LRCLIB' };

  if (ctx.videoId) {
    const text = await yt.getYTMusicLyrics(ctx.videoId).catch(() => null);
    const lines = text ? parsePlain(text) : [];
    if (lines.length) return { lines, label: 'YouTube Music' };
  }
  if (ctx.title && ctx.artist) {
    const data = await io.json(`https://api.lyrics.ovh/v1/${encodeURIComponent(ctx.artist)}/${encodeURIComponent(ctx.title)}`, { timeout: 3500 });
    const lines = parsePlain(data?.lyrics || '');
    if (lines.length) return { lines, label: 'lyrics.ovh' };
  }
  return null;
}

export async function plainFallback(ctx, io) {
  const found = await words(ctx, io);
  if (!found) return null;
  return { lines: found.lines, source: found.label,
    providerId: found.label === 'YouTube Music' ? 'yt' : found.label.toLowerCase() };
}
