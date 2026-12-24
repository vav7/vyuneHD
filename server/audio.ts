import { withTimeout } from './cache.ts';
import {
  audioIntent, rankEligibleRecordings, recordingEligibility, searchableTitle,
  type AudioIntent, type RecordingEvidence,
} from './match.ts';
import { splitArtists } from './normalize.ts';
import * as saavn from './saavn.ts';
import * as yt from './yt.ts';

interface Song extends RecordingEvidence {
  id: string;
  artists: string[];
  isUpload?: boolean;
}

interface RequestTrack extends RecordingEvidence {
  id: string;
  recordingId?: string;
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
  mediaId: string;
  recordingId: string;
  mode: AudioIntent;
  reason: string;
};

function eligibleSongs(tracks: Song[], target: RecordingEvidence) {
  return rankEligibleRecordings(tracks.filter(t => t?.id && !t.isUpload), target);
}

export function studioSongs(tracks: Song[], title: string, artist: string, album: string,
  duration: number, isExplicit: boolean | null = null, isVideo = false): Song[] {
  return eligibleSongs(tracks, { title, artist, album, duration, isExplicit, isVideo });
}

async function firstStream(...requests: Promise<Stream | null>[]) {
  return Promise.any(requests.map(async request => {
    const result = await request;
    if (!result?.url) throw new Error('Unavailable stream');
    return result;
  })).catch(() => null);
}

export async function resolveAudio(track: RequestTrack, failedClient?: string): Promise<Stream | null> {
  const { id, artist, title, preferOpus } = track;
  const youtube = (!track.source || track.source === 'yt') && /^[\w-]{11}$/.test(id);
  const target = { ...track, isVideo: track.isUpload || track.officialVideo };
  const recordingId = track.recordingId || id;
  const mode = audioIntent(target);
  const skipSaavn = failedClient === 'saavn';
  const skipClients = failedClient && !skipSaavn ? [failedClient] : [];
  const deadline = Date.now() + 6500;
  const bounded = <T>(request: Promise<T>, limit = Infinity) =>
    withTimeout(request, Math.max(1, Math.min(limit, deadline - Date.now())), null);

  async function video(videoId: string, row?: RecordingEvidence, exact = false): Promise<Stream | null> {
    if (Date.now() >= deadline) return null;
    const decision = row && recordingEligibility(row, target);
    if (row && (row.id !== videoId || !decision.ok)) return null;
    const result = await yt.resolveStream(videoId, { preferOpus, skipClients }).catch(() => null);
    if (!result?.url || (!exact && result.isVideoCut)) return null;
    const { details, ...media } = result;
    if (details?.id && details.id !== videoId) return null;
    if (!exact && details) {
      // The player response belongs to the already selected row. Check its
      // title and actual runtime against that row, even for a short film cut.
      const expected = row || target;
      const observed = { ...expected, title: details.title || expected.title,
        duration: details.duration || expected.duration, durationSec: undefined };
      if (!recordingEligibility(observed, { ...expected, isVideo: false }).ok) return null;
      if (/\s-\s*Topic$/i.test(details.author)) {
        const primary = details.author.replace(/\s-\s*Topic$/i, '');
        if (!recordingEligibility(expected, { ...expected, artists: [primary] }).ok) return null;
      }
    }
    return { ...media, videoId, source: 'yt', recordingId, mediaId: videoId,
      mode: exact ? 'exactVideo' : mode, reason: exact ? 'exact-video' : decision?.reason || 'selected-atv' };
  }

  async function saavnAudio(song: Song | null): Promise<Stream | null> {
    if (!song?.id || Date.now() >= deadline) return null;
    const decision = recordingEligibility(song, target);
    if (!decision.ok) return null;
    const media = await saavn.saavnStreamUrl(song);
    return media?.url ? { ...media, mime: 'audio/mp4', source: 'saavn', recordingId,
      mediaId: song.id, mode, reason: decision.reason } : null;
  }

  if (track.videoAudio) return youtube ? bounded(video(id, undefined, true)) : null;
  if (!title || !artist) return null;
  if (track.source === 'saavn' || (!track.source && /^[\w-]{8}$/.test(id))) {
    const details = await bounded(saavn.saavnDetails(id, deadline).catch(() => null), 2000);
    if (!details || details.id !== id || !recordingEligibility(details, target).ok) return null;
    if (!skipSaavn) {
      const direct = await bounded(saavnAudio(details).catch(() => null));
      if (direct) return direct;
    }
  }

  const catalog = skipSaavn ? Promise.resolve(null) : saavn.findSaavnMatch(title, artist, {
    album: track.album, duration: track.duration, explicit: track.explicit, isVideo: target.isVideo,
    language: track.language, isrc: track.isrc, edition: track.edition, subtitle: track.subtitle,
    deadline: Math.min(deadline, Date.now() + 2200),
  }).then(saavnAudio).catch(() => null);
  if (failedClient && !skipSaavn) {
    const recovery = await bounded(catalog, 2300);
    if (recovery) return recovery;
  }

  const direct = youtube && !target.isVideo ? video(id) : Promise.resolve(null);
  const linked = youtube && track.officialVideo
    ? yt.linkedCounterpart(id, 'ATV').then(entry => entry?.track ? video(entry.videoId, entry.track) : null).catch(() => null)
    : Promise.resolve(null);
  const selected = await bounded(firstStream(direct, linked), 1600);
  if (selected) return selected;

  const query = [searchableTitle(title, artist) || title, ...splitArtists(artist).slice(0, 2)].join(' ');
  const studio = bounded(yt.searchSongs(query, 12), 3000).then(async songs => {
    const matches = eligibleSongs(songs || [], target).filter(hit => hit.id !== id).slice(0, 3);
    if (!matches.length) return null;
    return firstStream(...matches.map(hit => video(hit.id, hit)));
  }).catch(() => null);

  const preferred = await bounded(firstStream(direct, linked, studio), youtube ? 3200 : 1200);
  if (preferred) return preferred;
  const fallback = await bounded(firstStream(direct, linked, studio, catalog));
  if (fallback) return fallback;
  // A playlist upload can retain its own cut, never a different video.
  return youtube && track.playlist && target.isVideo ? bounded(video(id, undefined, true)) : null;
}
