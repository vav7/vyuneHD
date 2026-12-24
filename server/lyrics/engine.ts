import {splitArtists} from '../normalize.ts';
/**
 * engine.ts — one lookup, start to finish.
 *
 *   1. CLEAN     the player's title/artist become what databases filed (text.js).
 *   2. IDENTIFY  BiniLyrics names the recording (its ISRC) in <=1.8 s, remembered per song, so providers
 *                that can ask by recording do, and cannot return the wrong edit.
 *   3. RACE      every provider starts at once, each with its own 7.5 s budget.
 *   4. PICK      progressively, not in arrival order and not waiting for the slowest:
 *                  return the first synced sheet and keep racing for upgrades;
 *                  words only   is the floor.
 *   5. UPGRADE   the answer goes out at once (`upgrading: true`); a background hunt writes any better
 *                sheet into the cache under the same key and the client picks it up by polling.
 *   6. REPAIR    nothing found? ask the identity engine for canonical names and re-ask the families that
 *                carry timing; still nothing? plain text, briefly cached.
 *
 * Never "not available" while anyone has the words; never an endless loop: every wait has a budget.
 */

import { AsyncResolver, TTLCache, withTimeout } from '../cache.ts';
import * as yt from '../yt.ts';
import { identify as identifyCanonical, isLabelish } from '../identify.ts';
import { sharesArtist } from '../match.ts';
import { createIo } from './io.ts';
import { lineHasWordTiming, hasLineSync, hasWordSync, providerId, sheetScore, tierOf } from './model.ts';
import { present } from './shape.ts';
import { artistVariants, cleanArtist, cleanTitle, normKey } from './text.ts';
import { identify as identifyRecording } from './providers/bini.ts';
import { plainFallback } from './providers/plain.ts';
import { PROVIDERS, providerFor } from './providers/index.ts';

/* ---------------------------- budgets ---------------------------- */

export const BUDGET = {
  total: 8_500, // the first answer, identification included
  response: 11_000, // the route's hard ceiling
  source: 7_500, // each provider's own
  isrc: 2_000, // how long identification may hold the recording-aware providers back
};

const DAY = 24 * 3600_000;
const PLAIN_TTL = 75_000;

/* ---------------------------- caches ---------------------------- */

/** Every provider's sheet for a song, from the main run, so choosing a provider the menu LISTS is a lookup. */
type Sheet = NonNullable<Awaited<ReturnType<typeof runProvider>>>;
export const book = new TTLCache<Record<string, Sheet>>({ max: 500, ttl: 7 * DAY });
const BOOK_PER_SONG = 20;

export const answers = new AsyncResolver(new TTLCache({ max: 400, ttl: 7 * DAY }), {
  ttl: 7 * DAY,
  staleFor: 30 * DAY,
  // A miss is remembered only briefly: providers are flaky, and a long sentence on "no lyrics" outlived the outage that caused it.
  negativeTtl: 30_000,
});

const answerTtl = (a) => (a?.upgrading ? 30_000 : a?.primary?.estimated ? 10 * 60_000 : a?.primary && !a.primary.isSynced ? PLAIN_TTL : undefined);

/** Recordings already identified: full recording evidence → { isrc, hit }. Small LRU, memory only. */
const recordings = new Map();
const RECORDINGS_MAX = 500;

/* ---------------------------- context ---------------------------- */

export const songKey = (p) => JSON.stringify([p.recordingId,p.revision,p.isrc,p.videoId,p.musicId,p.albumId,p.album,
  p.rawTitle || p.title,p.rawArtist || p.artist,p.duration,p.edition,p.subtitle,p.language,p.explicit]);
const rawIdentity = ctx => ({...ctx,title:ctx.rawTitle || ctx.title,artist:ctx.rawArtist || ctx.artist});

/** Title/artist as providers want them; an artist-less upload recovers its artist from the search that found it. */
export function contextFrom(params) {
  let rawTitle = params.title || '';
  let album = params.album || undefined;

  // Extract movie / album franchise from title before cleanTitle if album is missing
  if (!album && rawTitle) {
    const fromMatch = rawTitle.match(/\s*[(\[]\s*from\s+["']?([^)"']+)["']?\s*[)\]]/i);
    if (fromMatch && fromMatch[1]) {
      album = fromMatch[1].trim();
    } else if (rawTitle.includes('|')) {
      const parts = rawTitle.split('|').map((p) => p.trim()).filter(Boolean);
      if (parts[1]) album = parts[1];
    }
  }

  const title = cleanTitle(rawTitle) || rawTitle || '';
  let artist = cleanArtist(params.artist || '');
  if (!artist && params.q) {
    const known = new Set(normKey(title).split(' '));
    const rest = normKey(params.q).split(' ').filter((t) => t.length > 1 && !known.has(t)).join(' ');
    if (rest.length >= 3) artist = rest;
  }
  return {
    title, rawTitle, rawArtist:params.artist, recordingId:params.recordingId, revision:params.revision,
    albumId:params.albumId, edition:params.edition, subtitle:params.subtitle, language:params.language, explicit:params.explicit,
    artist,
    album,
    duration: params.duration || undefined,
    musicId: params.musicId,
    isrc: params.isrc || undefined,
    videoId: params.videoId || undefined,
    channel: params.channel || undefined,
  };
}

/** The watch-page record behind a YouTube video is the credit the words are filed under. */
function withWatchMeta(base, meta) {
  if (!meta?.title) return base;
  const metaArtist = (meta.artists || []).join(', ');
  return {
    ...base,
    title: cleanTitle(meta.title) || base.title,
    artist: base.artist && !isLabelish(base.artist) && sharesArtist(base.artist, metaArtist) ? base.artist : metaArtist || base.artist,
    album: base.album || meta.album || undefined,
    duration: base.duration || meta.duration || undefined,
  };
}

const weak = (ctx) => !ctx.artist || isLabelish(ctx.artist) || !ctx.album;

/* ---------------------------- running a provider ---------------------------- */

const usable = (sheet) =>
  !sheet?.estimated && sheet?.lines?.some(l => l.text?.some(t => t.text?.trim()));

async function runProvider(provider, ctx, io, env, ms = BUDGET.source) {
  try {
    // Canonical and watch metadata can change between attempts.
    const artist = ctx.artist?.trim() || '';
    const normalized = {
      ...ctx, artist, primaryArtist: splitArtists(artist)[0] || artist,
      title: ctx.title?.trim() || '', album: ctx.album?.trim() || undefined,
      duration: Number.isFinite(+ctx.duration) && +ctx.duration > 0 ? +ctx.duration : undefined,
      isrc: ctx.isrc?.replace(/[-\s]/g,'').toUpperCase() || undefined,
    };
    const sheet = await withTimeout(Promise.resolve().then(() => provider.run(normalized, io, env)), ms, null);
    if (!sheet?.lines?.length) return null;
    return { ...sheet, source: provider.label, providerId: provider.id };
  } catch {
    return null;
  }
}

/** Who is this recording? Asked of BiniLyrics, remembered. */
async function recordingOf(ctx, io, ms) {
  if (ctx.isrc) return { isrc: ctx.isrc, hit: null };
  const key = songKey(ctx);
  const known = recordings.get(key);
  if (known) {
    recordings.delete(key);
    recordings.set(key, known); // most recently used
    return known;
  }
  if (ms <= 0) return { isrc: null, hit: null };
  const hit = await withTimeout(identifyRecording(ctx, io).catch(() => null), ms, null);
  const found = { isrc: hit?.isrc || null, hit };
  if (hit) {
    recordings.set(key, found);
    if (recordings.size > RECORDINGS_MAX) recordings.delete(recordings.keys().next().value);
  }
  return found;
}

/* ---------------------------- the race ---------------------------- */

/**
 * Every provider running at once. `entries[i]` is provider i (i = priority). A settled entry holds its
 * usable sheet or null. `wait()` resolves on the next settle, so a picker can be woken by any answer
 * without polling.
 */
class Race {
  entries: { provider: typeof PROVIDERS[number]; i: number; sheet: Sheet | null; settled: boolean }[];
  waiters: (() => void)[] = [];
  constructor(providers, start) {
    this.entries = providers.map((provider, i) => ({ provider, i, sheet: null, settled: false }));
    for (const entry of this.entries) {
      start(entry.provider).then((sheet) => {
        entry.sheet = usable(sheet) ? sheet : null;
        entry.settled = true;
        const wake = this.waiters.splice(0);
        for (const resolve of wake) resolve();
      });
    }
  }

  wait(ms) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, Math.max(1, ms));
      this.waiters.push(() => { clearTimeout(timer); resolve(); });
    });
  }

  get allSettled() {
    return this.entries.every((e) => e.settled);
  }

  /** The best-scoring settled sheet that satisfies `tier` (a predicate over sheets). */
  best(tier) {
    return this.entries.filter((e) => e.sheet && tier(e.sheet)).sort((a, b) => sheetScore(b.sheet) - sheetScore(a.sheet))[0] || null;
  }

  /** Every sheet heard so far, best first. */
  heard() {
    return this.entries.filter((e) => e.sheet).map((e) => e.sheet).sort((a, b) => sheetScore(b) - sheetScore(a));
  }

  async pick(deadline) {
    for (;;) {
      const word = this.best(hasWordSync);
      if (word) return { sheet: word.sheet, upgrade: !this.allSettled };
      const line = this.best(hasLineSync);
      if (line) return { sheet: line.sheet, upgrade: true };
      if (this.allSettled) return { sheet: this.heard()[0] || null };
      const left = deadline - Date.now();
      if (left <= 0) return { sheet: null };
      await this.wait(left);
    }
  }

  /** Keep evaluating every provider while the client plays the provisional sheet. */
  async settle(onBetter) {
    do {
      onBetter(this.heard());
      if (this.allSettled) return;
      await this.wait(BUDGET.source);
    } while (true);
  }
}

/* ---------------------------- answers ---------------------------- */

function remember(bk, sheets) {
  const entry = book.get(bk) || {};
  for (const sheet of sheets) {
    if (!sheet || !usable(sheet)) continue;
    const id = sheet.providerId || providerId(sheet.source);
    if (!entry[id] || sheetScore(sheet) > sheetScore(entry[id])) entry[id] = sheet;
  }
  const keep = Object.entries(entry).sort(([, a], [, b]) => sheetScore(b) - sheetScore(a)).slice(0, BOOK_PER_SONG);
  book.set(bk, Object.fromEntries(keep));
}

/** The other sheets kept for the song, so choosing one never makes the rest vanish from the menu. */
function alternatesOf(bk, exceptSource) {
  const skip = String(exceptSource || '');
  return Object.values(book.get(bk) || {})
    .filter((s) => s.source !== skip)
    .sort((a, b) => sheetScore(b) - sheetScore(a))
    .map((s) => ({ source: s.source, tier: tierOf(s) === 'word' ? 'word' : 'line' }));
}

function answerFor(bk, winner, pool, upgrading) {
  remember(bk, [winner, ...pool]);
  const allHeard = Object.values(book.get(bk) || {});
  const combined = [...pool, ...allHeard];
  const listed = new Set([winner.source]);
  const alternates = [];
  for (const sheet of combined) {
    if (!sheet || listed.has(sheet.source)) continue;
    listed.add(sheet.source);
    const tier = tierOf(sheet);
    alternates.push({ source: sheet.source, tier: tier === 'estimated' ? 'plain' : tier });
  }
  const out = { status: 'ok', primary: present(winner), alternates: alternates.slice(0, 8) };
  return upgrading ? { ...out, upgrading: true } : out;
}

/* ---------------------------- repair ---------------------------- */

/** Ask the identity engine for the canonical names, then re-ask the families that carry timing. */
async function secondChance(ctx, io, env) {
  const identity = await withTimeout(identifyCanonical(rawIdentity(ctx)).catch(() => null), 2_500, null);
  if (!identity?.canonical && !identity?.isrc) return [];
  const better = {
    ...ctx,
    title: identity.canonical?.title ? cleanTitle(identity.canonical.title) || ctx.title : ctx.title,
    artist: identity.canonical?.artist && (!ctx.artist || isLabelish(ctx.artist)) ? identity.canonical.artist : ctx.artist,
    duration: ctx.duration || identity.canonical?.duration,
    isrc: ctx.isrc || identity.isrc || undefined,
  };
  const families = ['lyricsplus', 'betterlyrics-ttml', 'betterlyrics-qq', 'lrc.red', 'lrclib', 'unison', 'amll', 'netease', 'kugou', 'betterlyrics-kugou', 'yt'];
  const retry = await Promise.all(PROVIDERS.filter((p) => families.includes(p.id)).map((p) => runProvider(p, better, io, env)));
  return retry.filter(usable);
}

/* ---------------------------- a named provider ---------------------------- */

/** The UI's source switcher: one provider, with the raw names and then the canonical ones, so it never says "not found" because an upload's metadata was dirty. */
async function forced(name, ctx, bk, started, io, watchMetaP) {
  const provider = providerFor(name);
  const kept = book.get(bk)?.[provider?.id || name];
  if (kept?.lines) return { status: 'ok', primary: present(kept), alternates: alternatesOf(bk, kept.source) };
  if (!provider) return null;

  const left = () => Math.max(0, started + BUDGET.total - Date.now());
  const env = { recording: await recordingOf(ctx, io, Math.min(BUDGET.isrc, left())) };
  const identityP = ctx.isrc ? Promise.resolve(null) : identifyCanonical(rawIdentity(ctx)).catch(() => null);
  const attempt = (c, ms) => runProvider(provider, c, io, env, ms);

  const canonicalP = identityP.then(async (identity) => {
    if (!identity?.canonical && !identity?.isrc) return null;
    const title = identity.canonical ? cleanTitle(identity.canonical.title) || ctx.title : ctx.title;
    const base = ctx.artist && !isLabelish(ctx.artist) ? ctx.artist : identity.canonical?.artist || ctx.artist;
    const found = await Promise.all(
      artistVariants(base).map((artist) => attempt({ ...ctx, title, artist, duration: identity.canonical?.duration || ctx.duration, isrc: ctx.isrc || identity.isrc || undefined }, 4500)),
    );
    return found.find(usable) || null;
  });
  // A slow metadata lookup must never discard a usable provider response.
  const firstUsable = (requests) => withTimeout(Promise.any(requests.map(async request => {
    const result = await request;
    if (!usable(result)) throw new Error("No lyrics");
    return result;
  })).catch(() => null), left(), null);
  let sheet = await firstUsable([attempt(ctx, 5000), canonicalP]);
  if (!sheet && left() > 0) {
    const meta = await withTimeout(watchMetaP, left(), null);
    if (meta && left() > 0) sheet = await firstUsable([attempt(withWatchMeta(ctx, meta), 3500)]);
  }
  if (!sheet || !usable(sheet)) return null;
  remember(bk, [sheet]);
  return { status: 'ok', primary: present(sheet), alternates: alternatesOf(bk, sheet.source) };
}

/* ---------------------------- the lookup ---------------------------- */

async function lookup(params, forceSource, cacheKey) {
  const started = Date.now();
  const deadline = started + BUDGET.total;
  const left = () => Math.max(0, deadline - Date.now());
  const io = createIo();
  let ctx = contextFrom(params);
  const bk = songKey(params);

  // The video's own watch record, in the background: applied only when the upload's identity is weak.
  const watchMetaP = ctx.videoId && weak(ctx) ? withTimeout(yt.getTrackWatchMeta(ctx.videoId), 2500, null) : Promise.resolve(null);

  if (forceSource) return forced(forceSource, ctx, bk, started, io, watchMetaP);

  if (!ctx.isrc && weak(ctx)) ctx = withWatchMeta(ctx, await withTimeout(watchMetaP, Math.min(300, left()), null));

  // 1. Identify canonical metadata concurrently from the start (iTunes / Deezer ISRC)
  const identityP = ctx.isrc
    ? Promise.resolve({ isrc: ctx.isrc, canonical: null })
    : withTimeout(identifyCanonical(rawIdentity(ctx)).catch(() => null), Math.min(BUDGET.isrc, left()), null);

  // 2. Identification runs alongside the providers instead of in front of them
  const recordingP = recordingOf(ctx, io, Math.min(BUDGET.isrc, left()));
  const race = new Race(PROVIDERS, async (provider) => {
    let providerCtx = ctx;
    let env: { recording?: Awaited<ReturnType<typeof recordingOf>> } = {};
    const needsIsrcLookup = provider.needsRecording || ['lrc.red', 'amll', 'musixmatch'].includes(provider.id);
    if (needsIsrcLookup || weak(ctx)) {
      const waitMs = ctx.isrc ? 0 : Math.min(850, left());
      const [recording, identity] = await Promise.all([
        needsIsrcLookup
          ? withTimeout(recordingP, waitMs, { isrc: null, hit: null })
          : Promise.resolve(undefined),
        withTimeout(identityP, waitMs, null),
      ]);
      if (recording) env = { recording };
      if (identity?.canonical) {
        providerCtx = {
          ...ctx,
          title: cleanTitle(identity.canonical.title) || ctx.title,
          artist: ctx.artist && !isLabelish(ctx.artist) ? ctx.artist : (identity.canonical.artist || ctx.artist),
          album: ctx.album || identity.canonical.album || undefined,
          duration: ctx.duration || identity.canonical.duration || undefined,
          isrc: ctx.isrc || identity.isrc || undefined,
        };
      }
    }
    if (!providerCtx.isrc && env.recording?.isrc) providerCtx = { ...providerCtx, isrc: env.recording.isrc };
    const res = await runProvider(provider, providerCtx, io, env);
    if (res && usable(res)) remember(bk, [res]);
    return res;
  });


  const { sheet: first, upgrade } = await race.pick(deadline);

  if (!first) {
    // Nothing from the first pass: canonical names are the best hope, then the words-only fallback.
    let winner = null;
    for (const sheet of await secondChance(ctx, io, {recording:await recordingP})) if (!winner || sheetScore(sheet) > sheetScore(winner)) winner = sheet;
    winner ||= await withTimeout(plainFallback(ctx, io).catch(() => null), 4_000, null);
    return winner ? answerFor(bk, winner, [winner, ...race.heard()], false) : null;
  }
  if (!upgrade) return answerFor(bk, first, race.heard(), false);

  // Let the resolver store its provisional response before publishing upgrades.
  const provisional = answerFor(bk, first, race.heard(), true);
  setTimeout(async () => {
    let best = first;
    let pool = race.heard();
    let current = provisional;
    function publish(upgrading) {
      // A refresh may already have replaced this lookup.
      if (answers.cache.get(cacheKey) !== current) return;
      current = answerFor(bk, best, pool, upgrading);
      answers.cache.set(cacheKey, current, upgrading ? 30_000 : DAY);
    }
    try {
      await race.settle((heard) => {
        pool = heard;
        if (heard[0] && sheetScore(heard[0]) > sheetScore(best)) {
          best = heard[0];
          publish(true);
        }
      });
      if (!hasWordSync(best)) {
        const retry = await secondChance(ctx, io, { recording: await recordingP });
        pool.push(...retry);
        for (const sheet of retry) if (sheetScore(sheet) > sheetScore(best)) best = sheet;
      }
    } catch {
      // Retain the strongest result already seen on a provider failure.
    } finally {
      publish(false);
    }
  }, 0);
  return provisional;
}

/**
 * Main entry.
 *   { status:'ok', primary:{source,lines,isWordSynced,isSynced,songwriters,isrc,estimated,meta}, alternates:[{source,tier}], upgrading? }
 *   null when nothing was found (the resolver negative-caches that for 30 s)
 */
export function availableSources(params) {
  const order = ['syllable', 'word', 'line', 'plain'];
  return Object.entries(book.get(songKey(params)) || {}).map(([id, sheet]) => {
    const syllables = hasWordSync(sheet) && sheet.lines.some(l => lineHasWordTiming(l) && l.text.slice(0,-1).some(t => t.part));
    return { id, label: sheet.source, sync: syllables ? 'syllable' : tierOf(sheet) };
  }).sort((a,b) => order.indexOf(a.sync) - order.indexOf(b.sync));
}

export function fetchLyrics(params, { refresh = false, forceSource = null } = {}) {
  if (params.isLive ?? /\b(live|concert|unplugged|tiny desk|acoustic session)\b/i.test(params.title)) {
    if (!params.videoId) return Promise.resolve(null);
    const key = 'live:' + params.videoId;
    if (refresh) answers.cache.delete(key);
    return answers.resolve(key, async () => {
      const hit = await runProvider(PROVIDERS.find(p => p.id === 'yt'), {...params,isLive:true}, createIo(), {});
      return hit && hasLineSync(hit) ? {status:'ok',primary:present(hit),alternates:[]} : null;
    },answerTtl);
  }
  const key = `ly6:${songKey(params)}|${normKey(params.q || '')}|${forceSource || ''}`;
  if (refresh) answers.cache.delete(key);
  return answers.resolve(key, () => lookup(params, forceSource, key), answerTtl);
}
