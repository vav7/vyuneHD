import { collectRenderers, getYT, kindForBrowseId, parseDuration, pickThumb } from './yt.ts';
import { mergeSearchPages } from './search-quality.ts';
import { AsyncResolver, TTLCache } from './cache.ts';
import { continuePage, paginate } from './search-pages.ts';
import { withTimeout } from './cache.ts';

/** SearchFilter: the label and the `params` YouTube filters with. */
export const SEARCH_FILTERS = {
  all: null,
  songs: 'EgWKAQIIAWoKEAkQChAFEAMQBA==',
  videos: 'EgWKAQIQAWoKEAkQChAFEAMQBA==',
  albums: 'EgWKAQIYAWoKEAkQChAFEAMQBA==',
  artists: 'EgWKAQIgAWoKEAkQChAFEAMQBA==',
  playlists: 'EgWKAQIoAWoKEAkQChAFEAMQBA==',
};

export const normalizeFilter = (value) => {
  const key = String(value || 'all').toLowerCase();
  return Object.hasOwn(SEARCH_FILTERS,key) ? key : 'all';
};

/* ------------------------------------------------------------------ */
/* Small readers over the raw renderer JSON                            */
/* ------------------------------------------------------------------ */

const runsText = (node) =>
  node?.runs ? node.runs.map((run) => run.text || '').join('') : node?.simpleText || '';

const DURATION = /^\d{1,2}(?::\d{2}){1,2}$/;
const VIDEO_WORD = /\bvideos?\b/i;
import { TYPE_WORDS, isNotArtist } from './normalize.ts';
export { isNotArtist };
const pageTypeOf = (endpoint) =>
  String(
    endpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '',
  ).toUpperCase();

function hasExplicitBadge(renderer) {
  const badges = [...(renderer?.badges || []), ...(renderer?.subtitleBadges || [])];
  return badges.some(
    (badge) => badge?.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE',
  );
}

/** The artists and album a run list links out to. */
function creditsOf(runs = []) {
  const artists = [];
  const artistIds = [];
  let album = null;
  let albumId = null;
  for (const run of runs) {
    const endpoint = run?.navigationEndpoint?.browseEndpoint;
    const id = endpoint?.browseId;
    if (!id || !run.text) continue;
    const type = pageTypeOf(endpoint);
    if (type.includes('ARTIST') || (!type && id.startsWith('UC'))) {
      if (isNotArtist(run.text.trim())) continue;
      artists.push(run.text.trim());
      artistIds.push(id);
    } else if (type.includes('ALBUM') || id.startsWith('MPRE') || id.startsWith('FEmusic_library_album')) {
      if (!albumId) {
        album = run.text.trim();
        albumId = id;
      }
    }
  }
  return { artists, artistIds, album, albumId };
}

function splitByline(runs = []) {
  const text = runs.map((run) => run.text || '').join('');
  const parts = text
    .split(/\s*[•·|]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const rowType = parts.map((part) => part.toLowerCase()).find((part) => TYPE_WORDS.has(part)) || null;
  const plainArtist = parts.find((part) => !/^\d{4}$/.test(part) && !isNotArtist(part)) || null;
  const duration = [...parts].reverse().find((part) => DURATION.test(part)) || null;
  return { parts, rowType, plainArtist, duration };
}

function trackFrom({ id, title, byline, thumbs, fixedDuration = null, explicit, fallback = null, videoType }) {
  const { rowType, plainArtist, duration } = splitByline(byline);
  if (rowType === 'episode' || rowType === 'podcast') return null;
  const linked = creditsOf(byline);
  const fb = fallback || {};
  const validLinkedArtists = linked.artists;
  const validFbArtist = fb.artistName && !isNotArtist(fb.artistName) ? fb.artistName : null;
  const validPlainArtist = plainArtist && !isNotArtist(plainArtist) ? plainArtist : null;

  const artists = validLinkedArtists.length
    ? validLinkedArtists
    : validFbArtist
      ? [validFbArtist]
      : validPlainArtist
        ? [validPlainArtist]
        : [];
  const artistIds = validLinkedArtists.length
    ? linked.artistIds
    : validFbArtist && fb.artistId
      ? [fb.artistId]
      : [];
  if (!videoType || !['MUSIC_VIDEO_TYPE_ATV','MUSIC_VIDEO_TYPE_OMV'].includes(videoType)) return null;
  const video = videoType !== 'MUSIC_VIDEO_TYPE_ATV';
  return {
    id,
    source: 'yt',
    title,
    artists,
    artistIds,
    album: linked.album,
    albumId: linked.albumId,
    duration: parseDuration(duration || fixedDuration || ''),
    thumb: pickThumb(thumbs, video ? 'original' : 'row'),
    explicit: explicit || undefined,
    channel: video && validPlainArtist ? validPlainArtist : null,
    // A music-video upload is somebody's copy: the stream resolver sends it
    // through the catalogue matcher before playing it.
    isUpload: video,
    isVideo: video,
    mvVideoId:video?id:null,
  };
}

/** One `musicResponsiveListItemRenderer` as a song row, or null. */
function parseTrackRow(renderer, fallback) {
  const id =
    renderer?.playlistItemData?.videoId ||
    renderer?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint?.videoId;
  if (!id) return null;
  const columns = renderer.flexColumns || [];
  const title = runsText(columns[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
  if (!title) return null;
  const byline = columns
    .slice(1)
    .flatMap((c, i) => {
      const runs = c?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
      return i > 0 ? [{ text: ' • ' }, ...runs] : runs;
    });
  const fixedDuration = (renderer.fixedColumns || [])
    .map((column) => runsText(column?.musicResponsiveListItemFixedColumnRenderer?.text).trim())
    .find((text) => DURATION.test(text));
  return trackFrom({
    id,
    title,
    byline,
    videoType: collectRenderers(renderer, "musicVideoType")[0],
    thumbs: renderer.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
    fixedDuration,
    explicit: hasExplicitBadge(renderer),
    fallback,
  });
}

function browseKind(pageType, id) {
  if (pageType.includes('ALBUM')) return 'album';
  if (pageType.includes('ARTIST')) return 'artist';
  if (pageType.includes('PLAYLIST')) return 'playlist';
  return kindForBrowseId(id) || null;
}

/** An artist / album / playlist row, or null when the row is a song (or a dead end). */
function parseBrowseRow(renderer) {
  const endpoint = renderer?.navigationEndpoint?.browseEndpoint;
  const id = endpoint?.browseId;
  if (!id) return null;
  const pageType = pageTypeOf(endpoint);
  // Uploads YouTube never matched to the catalogue ("Episode" pages) are not music.
  if (pageType.includes('NON_MUSIC_AUDIO_TRACK') || pageType.includes('PODCAST')) return null;
  const columns = renderer.flexColumns || [];
  const title = runsText(columns[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
  if (!title) return null;
  const subtitle = runsText(columns[1]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
  // "Daily Top Music Videos" style compilations open onto nothing playable.
  if (pageType.includes('PLAYLIST') && (VIDEO_WORD.test(title) || VIDEO_WORD.test(subtitle))) return null;
  const kind = browseKind(pageType, id);
  if (!kind) return null;
  return {
    id,
    kind,
    title,
    subtitle: subtitle || null,
    thumb: pickThumb(renderer.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
  };
}

/** The promoted card at the top of the All page, when it is a song. */
function parseCardSong(card) {
  const id = card?.onTap?.watchEndpoint?.videoId;
  if (!id) return null;
  const title = runsText(card.title).trim();
  if (!title) return null;
  return trackFrom({
    id,
    title,
    videoType: collectRenderers(card, "musicVideoType")[0],
    byline: card.subtitle?.runs || [],
    thumbs: card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
    explicit: hasExplicitBadge({ subtitleBadges: card.subtitleBadges }),
  });
}

/** The promoted card when it is an artist, album or playlist. */
function parseCardBrowse(card) {
  const endpoint = card?.onTap?.browseEndpoint;
  const id = endpoint?.browseId;
  if (!id) return null;
  const pageType = pageTypeOf(endpoint);
  if (pageType.includes('NON_MUSIC_AUDIO_TRACK')) return null;
  const title = runsText(card.title).trim();
  if (!title) return null;
  const subtitle = runsText(card.subtitle).trim();
  if (pageType.includes('PLAYLIST') && (VIDEO_WORD.test(title) || VIDEO_WORD.test(subtitle))) return null;
  const kind = browseKind(pageType, id);
  if (!kind) return null;
  return {
    id,
    kind,
    title,
    subtitle: subtitle || null,
    thumb: pickThumb(card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails),
  };
}

/**
 * Who the song rows hung under an *artist* card are by. They say only
 * "Song • 3:16": the credit is on the card, stated once. (A song card's own
 * rows are other people's uploads, so they get no borrowed credit.)
 */
function cardCredit(card) {
  const endpoint = card?.onTap?.browseEndpoint;
  if (!endpoint || !pageTypeOf(endpoint).includes('ARTIST')) return null;
  const name = runsText(card.title).trim();
  if (!name) return null;
  return { artistId: endpoint.browseId, artistName: name };
}

/** The next-page token, read at exactly the depths YouTube uses. */
export function continuationToken(root) {
  const endpoint = collectRenderers(root, 'continuationItemRenderer')[0]?.continuationEndpoint;
  const direct = endpoint?.continuationCommand?.token;
  if (direct) return direct;
  for (const command of endpoint?.commandExecutorCommand?.commands || []) {
    if (command?.continuationCommand?.token) return command.continuationCommand.token;
  }
  return collectRenderers(root, 'nextContinuationData')[0]?.continuation || null;
}

/**
 * One page of search rows plus the token for the next one.
 * `includeVideos` is true only on the Videos filter: the mixed pages stay
 * music-only and music-video uploads belong to the Videos chip alone.
 */
export function parseSearchPage(data, { includeVideos = false, query = '' } = {}) {
  const rows = [];

  const cards = includeVideos ? [] : collectRenderers(data, 'musicCardShelfRenderer');
  for (const card of cards) {
    const song = parseCardSong(card);
    if (song) {
      if (!song.isVideo) rows.push({ kind: 'top', track: song });
      continue;
    }
    const item = parseCardBrowse(card);
    if (item) rows.push({ kind: 'browse', item, top: true });
  }

  // Rows inside an artist's promoted card, matched by identity below.
  const borrowed = new Map();
  for (const card of cards) {
    const credit = cardCredit(card);
    if (!credit) continue;
    for (const row of collectRenderers(card, 'musicResponsiveListItemRenderer')) borrowed.set(row, credit);
  }

  for (const renderer of collectRenderers(data, 'musicResponsiveListItemRenderer')) {
    // Browse rows first: an album row also carries a "play album" videoId in
    // its overlay, so checking for a track first would misread it as a song.
    const item = parseBrowseRow(renderer);
    if (item) {
      rows.push({ kind: 'browse', item });
      continue;
    }
    const track = parseTrackRow(renderer, borrowed.get(renderer));
    if (track && track.isVideo === includeVideos) rows.push({ kind: 'track', track });
  }
  return { rows: mergeSearchPages([rows], query), continuation: continuationToken(data) };
}

/** The completions out of a `music/get_search_suggestions` response. */
export function parseSearchSuggestions(data) {
  const out = [];
  for (const renderer of collectRenderers(data, 'searchSuggestionRenderer')) {
    const query =
      renderer?.navigationEndpoint?.searchEndpoint?.query || runsText(renderer?.suggestion);
    if (query && query.trim() && !out.includes(query.trim())) out.push(query.trim());
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Network                                                              */
/* ------------------------------------------------------------------ */

async function rawSearch(query, params, ms = 2000) {
  const yt = await getYT().catch(() => null);
  if (!yt) return null;
  const response = await withTimeout(
    yt.actions.execute('/search', { query, ...(params ? { params } : {}), client: 'YTMUSIC' }),
    ms,
    null,
  ).catch(() => null);
  return response?.data || null;
}

// InnerTube occasionally mixes entity types even with the filter chip set.
export function filterPage(page, filter) {
  if (filter === 'all') return page;
  const rows = page.rows.filter(row => {
    if (row.track) return row.track.isVideo ? filter === 'videos' : filter === 'songs';
    return row.item.kind + 's' === filter;
  });
  return { ...page, rows };
}

// One delayed retry for a stalled request. Normal responses cost one upstream call.
async function firstPageData(query, params) {
  let timer;
  const attempt = async () => {
    const page = await rawSearch(query, params);
    if (!page) throw new Error('Music search unavailable');
    return page;
  };
  const delayed = new Promise(resolve => { timer = setTimeout(resolve, 1200); });
  try {
    return await Promise.any([attempt(), delayed.then(attempt)]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

/** First page for `query` under `filter`. null means YouTube did not answer. */
export async function ytPage(query, filter = 'all') {
  const name = normalizeFilter(filter);
  const data = await withTimeout(firstPageData(query, SEARCH_FILTERS[name]), 2200, null);
  if (!data) return null;
  return filterPage(parseSearchPage(data, { includeVideos: name === 'videos', query }), name);
}

/** The page after `token`. null means YouTube did not answer. */
async function nextYTPage(token:string, filter:string, query:string) {
  const yt = await getYT().catch(() => null);
  if (!yt) return null;
  const response = await withTimeout(
    yt.actions.execute('/search', { token, client: 'YTMUSIC' }),
    2000,
    null,
  ).catch(() => null);
  if (!response?.data) return null;
  const name = normalizeFilter(filter);
  return filterPage(parseSearchPage(response.data, { includeVideos: name === 'videos', query }), name);
}


export function searchContinuation(token:string, filter:string, query:string) {
  return continuePage(token,query,filter,nextYTPage);
}

const prefixes = new AsyncResolver(new TTLCache({max:512}), {ttl:600_000});
export async function searchSuggestions(query:string) {
  const input = query.normalize('NFKC').trim();
  return prefixes.resolve('ytm-search-v2:en-'+(process.env.YT_LOCATION || 'US')+':'+input.toLowerCase(), async () => {
    const response = await withTimeout(getYT().then(yt =>
      yt.actions.execute('/music/get_search_suggestions', {input, client:'YTMUSIC', parse:false})
    ), 3000, null);
    if (!response?.data || response.data.error) return null;
    return {items:parseSearchSuggestions(response.data), rows:[]};
  }).catch(()=>null);
}

// The quick native completions stay independent. A separately cached, bounded
// metadata lookup yields rich catalog cards without delaying text suggestions.
const previewRows = new AsyncResolver(new TTLCache({max:256}), {ttl:300_000});
export async function searchTypeahead(query:string) {
  const input=query.normalize('NFKC').trim();
  if(input.length<2||input.length>160)return {rows:[]};
  return previewRows.resolve('ytm-typeahead-v1:'+(process.env.YT_LOCATION||'US')+':'+input.toLowerCase(),async()=>{
    const page=await ytPage(input,'all').catch(()=>null);
    if(!page)return null;
    return {rows:page.rows.filter(row=>row.kind==='browse'||(row.track&&!row.track.isVideo&&!row.section)).slice(0,6)};
  }).catch(()=>null);
}

export async function searchPage(query:string,filter='all',size=40) {
  const name = normalizeFilter(filter);
  const page = await ytPage(query.normalize('NFKC'),name).catch(()=>null);
  return page && paginate(page,query,name,size);
}
