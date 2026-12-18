import { withTimeout } from './cache.ts';
import { allowedVersion } from './catalog.ts';
import { cleanTitle } from './lyrics/text.ts';
import { ranked, toMatchCandidate } from './match.ts';
import * as saavn from './saavn.ts';
import * as yt from './yt.ts';

interface Song {
  id: string;
  title: string;
  artists: string[];
  duration?: number;
  isUpload?: boolean;
}

interface RequestTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  isUpload: boolean;
  playlist: boolean;
  officialVideo?: boolean;
  videoAudio: boolean;
  preferOpus: boolean;
  explicit: boolean | null;
  source?: string;
}

type Stream = {
  url: string;
  source: 'yt' | 'saavn';
  client?: string;
  videoId?: string;
  isVideoCut?: boolean;
  contentLength?: number | null;
  mime: string;
  bitrate: number;
};

export function studioSongs(tracks: Song[], title: string, artist: string, album: string,
  duration: number, isExplicit: boolean | null = null, isVideo = false): Song[] {
  const candidates = tracks.filter(t => t?.id && !t.isUpload && allowedVersion(t.title, title) &&
    (t.title.match(/\b(?:live|concert|tour|stage|performance|rehearsal|skit|dialogue|scene|reaction|cover)\b/gi) ?? [])
      .every(word => new RegExp('\\b' + word + '\\b', 'i').test(title)));
  return ranked(candidates.map(toMatchCandidate), {
    title, artist, album: album || null, durationSec: duration || null, isExplicit, isVideo,
  });
}

async function firstStream(...requests: Promise<Stream | null>[]) {
  return Promise.any(requests.map(async request => {
    const result = await request;
    if (!result?.url) throw new Error('Unavailable stream');
    return result;
  })).catch(() => null);
}

async function saavnAudio(song: Song | null): Promise<Stream | null> {
  const media = song && await saavn.saavnStreamUrl(song);
  return media?.url ? { ...media, mime: 'audio/mp4', source: 'saavn' } : null;
}

export async function resolveAudio(track: RequestTrack, failedClient?: string) {
  const { id, artist, album, duration, isUpload, explicit, preferOpus } = track;
  const youtube = /^[\w-]{11}$/.test(id);
  const title = cleanTitle(track.title.split('|')[0], artist);
  const featArtist = track.title.match(/\b(?:feat|ft|featuring)\.?\s+([^\])|]+)/i)?.[1]?.trim();
  const skipSaavn = failedClient === 'saavn' && !!title;
  const skipClients = failedClient && !skipSaavn ? [failedClient] : [];

  async function tryVideo(videoId: string, allowNonAtv = false): Promise<Stream | null> {
    const result = await yt.resolveStream(videoId, { preferOpus, skipClients }).catch(() => null);
    if (!result?.url || (!allowNonAtv && result.isVideoCut)) return null;
    return { ...result, videoId, source: 'yt' };
  }

  // Explicit video playback must use the audio from the same cut.
  if (track.videoAudio && youtube) return tryVideo(id, true);
  if (!skipSaavn && (track.source === 'saavn' || (!youtube && /^[\w-]{8}$/.test(id)))) {
    const direct = await saavn.saavnDetails(id).then(saavnAudio).catch(() => null);
    if (direct) return direct;
  }
  if (!title) return youtube ? tryVideo(id, true) : null;

  const saavnLookup = skipSaavn ? Promise.resolve(null) : saavn.findSaavnMatch(title, artist, {
    album, duration, featArtist, explicit, isVideo: isUpload,
  }).then(saavnAudio).catch(() => null);
  const saavnPromise = withTimeout(saavnLookup, 2500);

  // Keep a video cut for last-resort
  // playlist playback without performing a second player lookup.
  const direct = youtube ? tryVideo(id, true) : null;
  const linked = youtube && track.officialVideo
    ? yt.linkedCounterpart(id, 'ATV').then(entry => entry ? tryVideo(entry.videoId) : null).catch(() => null)
    : Promise.resolve(null);
  if (track.officialVideo) {
    const preferred = await withTimeout(linked, 650, null);
    if (preferred) return preferred;
  } else if (direct && !isUpload) {
    const winner = await withTimeout(firstStream(saavnPromise, direct.then(s => s && !s.isVideoCut ? s : null)), 2500);
    if (winner) return winner;
  } else if (isUpload) {
    const quick = await withTimeout(saavnPromise, 100, null);
    if (quick) return quick;
  }

  const matches = withTimeout(yt.searchSongs([title, artist, featArtist].filter(Boolean).join(' '), 12), 2500)
    .then(songs => studioSongs(songs ?? [], title, artist, album, duration, explicit, isUpload)
      .filter(hit => hit.id !== id).slice(0, 3)).catch(() => []);
  const studio = matches.then(hits => hits.length ? tryVideo(hits[0].id) : null);
  const studioRace = firstStream(linked, withTimeout(saavnLookup, 4500), studio);
  // Resolve the original concurrently, but give the studio cut priority.
  const winner = direct && (isUpload || track.playlist)
    ? await withTimeout(studioRace, 950, null)
    : await studioRace;
  if (winner) return winner;

  // Keep listening for the preferred stream if the original is slow.
  const original = direct?.then(stream =>
    stream && (!stream.isVideoCut || isUpload || track.playlist) ? stream : null);
  const playable = original ? await firstStream(studioRace, original) : await studioRace;
  if (playable) return playable;
  // A slow catalogue match can finish after its race deadline while YouTube
  // is retrying. Reuse that result before reporting a missing stream.
  const remaining = (await matches).slice(1).map(hit => tryVideo(hit.id));
  return firstStream(withTimeout(saavnLookup, 2000), ...remaining);
}
