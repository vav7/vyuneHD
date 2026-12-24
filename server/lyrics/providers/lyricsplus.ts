/**
 * LyricsPlus — multi-mirror Apple Music & Spotify word-synced lyrics provider.
 *
 * Direct, zero-config integration across resilient community mirrors.
 * Supports rich syllable-level word sync (type: "Word") and line sync (type: "Line").
 */

import { sheetScore, lineSynced, makeLine, syl } from '../model.ts';
import { respaced } from '../shape.ts';
import { artistVariants, cleanArtist, cleanTitle } from '../text.ts';
import { isThisSong } from '../verify.ts';

const MIRRORS = [
  'https://lyricsplus.binimum.org/v2/lyrics/get',
  'https://lyricsplus.prjktla.my.id/v2/lyrics/get',
  'https://lyricsplus.atomix.one/v2/lyrics/get',
  'https://lyricsplus.prjktla.workers.dev/v2/lyrics/get',
];

function parseLyricsPlus(data, ctx) {
  if (!data || !Array.isArray(data.lyrics) || data.lyrics.length === 0) return null;

  // Verify song match if metadata is returned
  if (data.metadata?.title) {
    const cand = {
      title: data.metadata.title,
      artist: data.metadata.artist || '',
      album: data.metadata.album || null,
    };
    if (!isThisSong(cand, ctx)) return null;
  }

  const isWord = String(data.type || '').toLowerCase() === 'word';
  const lines = [];

  for (const line of data.lyrics) {
    if (!line) continue;
    const timestamp = Number(line.time) || 0;
    const endtime = timestamp + (Number(line.duration) || 0);
    const oppositeTurn = line.element?.singer === 'v2';

    const syllables = line.syllabus ?? line.syllables;
    if (isWord && Array.isArray(syllables) && syllables.some(s => s?.text?.trim())) {
      const parts = syllables.filter(s => s?.text).map((s, idx) => {
        const sStart = Number(s.time) || timestamp;
        const sEnd = sStart + (Number(s.duration) || 0);
        const text = String(s.text ?? '');
        const part = idx < syllables.length - 1 && !/\s$/.test(text);
        return syl(text, sStart, sEnd, { part });
      });

      lines.push(
        makeLine({
          text: respaced(parts, line.text || ''),
          oppositeTurn,
          timestamp,
          endtime,
          isWordSynced: true,
        }),
      );
    } else if (line.text && String(line.text).trim()) {
      lines.push({
        ...lineSynced(String(line.text), timestamp, endtime),
        oppositeTurn,
      });
    }
  }

  if (!lines.length) return null;

  return {
    lines,
    isrc: data.metadata?.isrc || undefined,
    songwriters: Array.isArray(data.metadata?.songWriters)
      ? data.metadata.songWriters.join(', ')
      : data.metadata?.songWriters || undefined,
  };
}

async function fetchFromMirror(url, query, io) {
  const p = new URLSearchParams(query);
  const data = await io.json(`${url}?${p}`, { timeout: 3500 });
  return data;
}

export default {
  id: 'lyricsplus',
  label: 'LyricsPlus',
  async run(ctx, io) {
    if (!ctx.title || !ctx.artist) return null;

    const cleanedTitle = cleanTitle(ctx.title, ctx.artist) || cleanTitle(ctx.title) || ctx.title;
    const artists = [
      ...new Set([
        cleanArtist(ctx.primaryArtist || ctx.artist),
        ...artistVariants(ctx.artist, ctx.title, 3).map(cleanArtist),
        ctx.artist,
      ].filter(Boolean)),
    ];
    const queries = artists.map((artist) => ({ title: cleanedTitle, artist }));
    if (cleanedTitle !== ctx.title) queries.push({ title: ctx.title, artist: ctx.artist });

    for (const q of queries) {
      if (!q.title || !q.artist) continue;

      // A fast line-only mirror must not hide another mirror's word timestamps.
      const results = await Promise.allSettled(MIRRORS.map(async (mirror) =>
        parseLyricsPlus(await fetchFromMirror(mirror, q, io), ctx)));
      const best = results.flatMap((r) => r.status === 'fulfilled' && r.value ? [r.value] : [])
        .sort((a,b) => sheetScore(b) - sheetScore(a))[0];
      if (best) return best;
    }

    return null;
  },
};
