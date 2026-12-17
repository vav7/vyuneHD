/**
 * providers/index.ts — every timed provider, in priority order.
 *
 * The order is the tie-break when two sheets score alike and decides who is waited for: a source
 * ranked higher is given a short grace to overtake a sheet already in hand. Musixmatch is optional and uses the configured API key.
 */

import lyricsplus from './lyricsplus.ts';
import lrcred from './lrcred.ts';
import * as betterlyrics from './betterlyrics.ts';
import musixmatch from './musixmatch.ts';
import lrcmux from './lrcmux.ts';
import soda from './soda.ts';
import petitlyrics from './petitlyrics.ts';
import megalobiz from './megalobiz.ts';
import qq from './qq.ts';
import lrclib from './lrclib.ts';
import unison from './unison.ts';
import amll from './amll.ts';
import bini from './bini.ts';
import netease from './netease.ts';
import kugou from './kugou.ts';
import yt from './yt.ts';

export const PROVIDERS = [
  lyricsplus,
  lrcred,
  betterlyrics.ttml,
  betterlyrics.qq,
  betterlyrics.kugou,
  musixmatch,
  lrcmux,
  soda,
  petitlyrics,
  megalobiz,
  qq,
  lrclib,
  unison,
  amll,
  bini,
  netease,
  kugou,
  yt,
];

const ALIASES = {
  lyricsplus: 'lyricsplus',
  'lyrics plus': 'lyricsplus',
  lrcred: 'lrc.red',
  'lrc.red': 'lrc.red',
  betterlyrics: 'betterlyrics-ttml',
  'better lyrics': 'betterlyrics-ttml',
  'betterlyrics qq': 'betterlyrics-qq',
  'better lyrics qq': 'betterlyrics-qq',
  'betterlyrics-qq': 'betterlyrics-qq',
  'betterlyrics-ttml': 'betterlyrics-ttml',
  'betterlyrics kugou': 'betterlyrics-kugou',
  'better lyrics kugou': 'betterlyrics-kugou',
  'betterlyrics-kugou': 'betterlyrics-kugou',
  lrclib: 'lrclib',
  'lrc lib': 'lrclib',
  unison: 'unison',
  amll: 'amll',
  bini: 'bini',
  binilyrics: 'bini',
  'bini lyrics': 'bini',
  netease: 'netease',
  kugou: 'kugou',
  yt: 'yt',
  'youtube music': 'yt',
  youtubemusic: 'yt',
};

/** Find a provider by id, label, or the lowercased label the client sends back. */
export function providerFor(name) {
  const raw = String(name || '').trim().toLowerCase();
  const directId = ALIASES[raw] || ALIASES[raw.replace(/[^a-z0-9]+/g, ' ')];
  if (directId) {
    const found = PROVIDERS.find((p) => p.id === directId);
    if (found) return found;
  }
  const key = raw.replace(/[^a-z0-9.]+/g, '');
  return (
    PROVIDERS.find(
      (p) =>
        p.id.replace(/[^a-z0-9.]+/g, '') === key ||
        p.label.toLowerCase().replace(/[^a-z0-9.]+/g, '') === key ||
        p.id.toLowerCase().includes(key) ||
        p.label.toLowerCase().includes(key),
    ) || null
  );
}
