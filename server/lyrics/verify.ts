/**
 * verify.ts — is this candidate the recording that is playing?
 *
 * Catalogues are full of songs that share a title, and a sheet filed under one
 * of them is a cover's or a re-upload's, whose words are somebody else's. A
 * miss is recoverable (the next provider gets its turn); the wrong words
 * scrolling in time with the right song is not. So every test is a
 * requirement, not a score.
 */

import {
  score as matchScore,
  sharesArtist,
  albumKey,
  areSequelClash,
  stripFilmPackaging,
  extractFilmContext,
  romajiOf,
  indicBridge,
  CREDIT_OVERRIDE_SEC,
} from '../match.ts';
import { cleanTitle, normKey, VERSION_WORDS } from './text.ts';

function extractPartNum(str) {
  if (!str) return null;
  const s = String(str).toLowerCase();
  const m = s.match(/\b(?:part|pt|chapter|vol|volume)?\s*([0-9]+|[ivx]+)\b/i);
  if (!m) return null;
  const val = m[1].toLowerCase();
  if (val === 'i' || val === '1') return 1;
  if (val === 'ii' || val === '2') return 2;
  if (val === 'iii' || val === '3') return 3;
  if (val === 'iv' || val === '4') return 4;
  if (val === 'v' || val === '5') return 5;
  const num = parseInt(val, 10);
  return Number.isFinite(num) ? num : null;
}

/**
 * The recording matcher's judgement, plus strict rules for lyrics:
 *  - Credit must agree when artist is known;
 *  - Core song title must agree (never a substring of a completely different track);
 *  - Sequels / Part 1 vs Part 2 / album clash must not match the wrong movie or take.
 */
export function isThisSong(candidate, { title, artist, duration, album }) {
  if (!candidate || !title) return false;

  const target = {
    title: title || '',
    artist: artist || '',
    durationSec: duration > 0 ? duration : null,
    album: album || null,
    isExplicit: null,
  };
  const cand = { isExplicit: null, album: null, ...candidate };

  // 1. Core title check: candidate must share the core title (including script/romaji bridge)
  const targetCore = coreOf(title, artist);
  const candCore = coreOf(cand.title || '', cand.artist || '');
  if (!targetCore || !candCore) return false;

  const cleanT = normKey(cleanTitle(title, artist));
  const cleanC = normKey(cleanTitle(cand.title || '', cand.artist || ''));
  const targetCompact = targetCore.replace(/\s+/g, '');
  const candCompact = candCore.replace(/\s+/g, '');
  const targetBridge = normKey(romajiOf(targetCore)).replace(/\s+/g, '');
  const candBridge = normKey(romajiOf(candCore)).replace(/\s+/g, '');
  const titleMatches =
    targetCore === candCore ||
    cleanT === cleanC ||
    (targetCompact.length >= 4 && candCompact.length >= 4 && (
      targetCompact === candCompact ||
      (targetBridge && candBridge && targetBridge === candBridge) ||
      indicBridge(targetCompact, candCompact)
    ));
  
  if (!titleMatches && matchScore(cand, target) == null) {
    return false;
  }

  // 2. Duration check: if both durations are known, they must not severely disagree
  if (target.durationSec && cand.durationSec) {
    const diff = Math.abs(target.durationSec - cand.durationSec);
    const maxDiff = Math.max(8, Math.min(18, target.durationSec * 0.08));
    if (diff > maxDiff) {
      return false;
    }
  }

  // 3. Artist verification
  if (artist && cand.artist) {
    if (!sharesArtist(artist, cand.artist)) {
      // Allow composer-vs-singer splits (e.g. "Pritam" vs "Arijit Singh") when
      // both title AND exact runtime match within CREDIT_OVERRIDE_SEC (2s).
      const exactTitle = targetCore === candCore || cleanT === cleanC;
      const exactDuration = Boolean(
        target.durationSec &&
        cand.durationSec &&
        Math.abs(target.durationSec - cand.durationSec) <= CREDIT_OVERRIDE_SEC,
      );
      if (!exactTitle || !exactDuration) return false;
    }
  } else if (artist && !cand.artist) {
    // If target artist is known, candidate without artist MUST match title tightly
    if (targetCore !== candCore && cleanT !== cleanC) return false;
    // And if duration is known on both, must be within 6s
    if (target.durationSec && cand.durationSec && Math.abs(target.durationSec - cand.durationSec) > 6) {
      return false;
    }
  }

  // 4. Sequel / Part Disambiguation (e.g. Awarapan 1 vs Awarapan 2)
  // Strip film packaging ("(From \"Awarapan 2\")") from titles and compare film/album context separately
  // so soundtrack anthology albums don't reject the sequel song's own lyrics.
  const targetFilm = extractFilmContext(title, album);
  const candFilm = extractFilmContext(cand.title, cand.album);
  if (targetFilm && candFilm && areSequelClash(targetFilm, candFilm)) {
    return false;
  }
  const bareTargetTitle = stripFilmPackaging(title);
  const bareCandTitle = stripFilmPackaging(cand.title);
  if (areSequelClash(bareTargetTitle, bareCandTitle)) {
    return false;
  }
  const targetPart = extractPartNum(bareTargetTitle) || extractPartNum(targetFilm);
  const candPart = extractPartNum(bareCandTitle) || extractPartNum(candFilm);
  if (targetPart != null && candPart != null && targetPart !== candPart) {
    return false;
  }
  if (targetPart != null && targetPart > 1 && candPart === 1) {
    return false;
  }

  // 5. Album Disambiguation (if albums exist on both and distinctly conflict)
  if (album && cand.album) {
    const ak1 = albumKey(album);
    const ak2 = albumKey(cand.album);
    if (ak1 && ak2 && ak1 !== ak2) {
      // If albums are completely different movie franchises/titles and duration differs by > 10s, reject
      if (target.durationSec && cand.durationSec && Math.abs(target.durationSec - cand.durationSec) > 10) {
        return false;
      }
    }
  }

  // 6. Version marker check: versions must not disagree
  const v1 = versionOf(title);
  const v2 = versionOf(cand.title || '');
  if (!sameSet(v1, v2)) {
    return false;
  }

  return true;
}

/* ---- the strict matcher for free-text search hits ---- */

const BRACKETED = /[(\[][^)\]]*[)\]]/g;
export const coreOf = (title, artist = '') => {
  const precleaned = artist ? cleanTitle(title, artist) : String(title || '');
  const stripped = precleaned.replace(BRACKETED, ' ').trim();
  const parts = stripped.split(/\s*[-–—]\s*/);
  if (parts.length > 1) {
    const p0 = normKey(parts[0]);
    const p1 = normKey(parts[1]);
    // If parts[0] looks like the artist name ("Arijit Singh - Tum Hi Ho"), take parts[1] instead.
    if (artist && p0 && p1 && sharesArtist(artist, p0) && !sharesArtist(artist, p1)) {
      return p1;
    }
    if (p0 && p0.length >= 2) return p0;
  }
  return normKey(stripped) || normKey(title);
};
export const versionOf = (title) => {
  const extras = `${(title.match(BRACKETED) || []).join(' ')} ${title.split(/\s*[-–—]\s*/).slice(1).join(' ')} ${title}`;
  return new Set(normKey(extras).split(' ').filter((w) => VERSION_WORDS.has(w)));
};
export const artistsOf = (artist) =>
  new Set(String(artist).split(/\s*(?:,|&|;|\/|\s+and\s+|\s+x\s+|\s+with\s+|\s+feat\.?\s+|\s+ft\.?\s+)\s*/i).map(normKey).filter(Boolean));
export const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * The hit that is this recording, or null if none of them surely is:
 *  - the title, outside its brackets and any " - " suffix, is the same;
 *  - the version words (live, remix, acoustic…) are the same on both sides;
 *  - at least one credited artist is shared;
 *  - the length is within `tolerance` seconds, when both are known.
 * Of the hits that pass, the closest in length wins; the search's own rank breaks a tie.
 */
export function bestHit(hits, { title, artist, duration }, { tolerance = 4, accept = (_hit: { isrc?: string }): boolean => true } = {}) {
  const wantedTitle = coreOf(title, artist);
  const wantedVersion = versionOf(title);
  const wantedArtists = artistsOf(artist);
  const reqClean = normKey(cleanTitle(title, artist));
  const distance = (h) => (duration > 0 && h.duration != null ? Math.abs(h.duration - duration) : 0);
  return (
    hits
      .filter((h) => {
        const name = h.title || h.trackName || h.track_name;
        const hitArtistRaw = h.artist || h.artistName || h.artist_name || '';
        if (!name || !accept(h)) return false;
        const candTitle = coreOf(name, hitArtistRaw);
        const candClean = normKey(cleanTitle(name, hitArtistRaw));
        const titleMatch = candTitle === wantedTitle || candClean === reqClean || candClean === wantedTitle || candTitle === reqClean;
        const hitArtists = artistsOf(hitArtistRaw);
        const artistMatch = !wantedArtists.size || [...hitArtists].some((a) => [...wantedArtists].some((wa) => wa === a || wa.includes(a) || a.includes(wa)));
        const exactRuntimeCredit = Boolean(
          duration > 0 &&
          h.duration != null &&
          Math.abs(h.duration - duration) <= CREDIT_OVERRIDE_SEC &&
          (candTitle === wantedTitle || candClean === reqClean),
        );
        return (
          titleMatch &&
          sameSet(versionOf(name), wantedVersion) &&
          (artistMatch || exactRuntimeCredit) &&
          distance(h) <= tolerance
        );
      })
      .sort((a, b) => distance(a) - distance(b))[0] || null
  );
}
