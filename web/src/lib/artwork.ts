import type { Track } from "./types";
/* artwork.ts — size-snapping for the image CDNs the catalogue answers with.
 *
 * The square sizes YouTube Music's own pages request: googleusercontent
 * resizes on demand and answers bursts of uncached sizes with 429, so
 * snapping to the standard ladder keeps requests on cached variants.
 * JioSaavn's CDN works the same way with its 50x50/150x150/500x500 tokens.
 */

const SQUARE_SIZES = [300, 544, 1080];

const RESIZABLE = /googleusercontent\.com|ggpht\.com/;
const SAAVN = /saavncdn\.com/;
const MZSTATIC = /mzstatic\.com/i;

export const isVideoThumbnail = (url?: string | null) =>
  !!url && /(?:^|\/\/)(?:(?:i\d*\.)?ytimg\.com|img\.youtube\.com)\//i.test(url);

/** Request a standard CDN variant sized for the visible frame. */
export function sizedArtwork(
  url: string | null | undefined,
  cssPx: number,
): string {
  if (!url) return "";
  const dpr =
    typeof window === "undefined"
      ? 2
      : Math.min(2, window.devicePixelRatio || 1);
  const needed = cssPx * dpr;
  if (SAAVN.test(url))
    return saavnAtPixels(url, needed <= 50 ? 50 : needed <= 150 ? 150 : 500);
  if (MZSTATIC.test(url)) {
    const size =
      [60, 120, 240, 480, 640, 960, 1200].find((px) => px >= needed) ?? 1200;
    return artworkAtPixels(url, size);
  }
  if (!RESIZABLE.test(url)) return url;
  const size =
    SQUARE_SIZES.find((s) => s >= (cssPx < 500 ? Math.min(544,needed) : 1080)) ??
    SQUARE_SIZES[SQUARE_SIZES.length - 1]!;
  return artworkAtPixels(url, size);
}

/** Keep the source crop for widescreen art. Never send a square request for a banner. */
export function sizedBanner(url: string, width: number) {
  if (!MZSTATIC.test(url) && !RESIZABLE.test(url)) return url;
  const dimensions = MZSTATIC.test(url)
    ? /\/(\d+)x(\d+)(?=[a-zA-Z]*\.)/
    : /=w(\d+)-h(\d+)/;
  return url.replace(dimensions, (match, w, h) => {
    if (!(+w > width && +h > 0)) return match;
    const height = Math.round((width * Number(h)) / Number(w));
    return MZSTATIC.test(url)
      ? "/" + width + "x" + height
      : "=w" + width + "-h" + height;
  });
}

/** A square artwork at an exact pixel size (media session, canvases). */
export function artworkAtPixels(url: string, px: number): string {
  if (MZSTATIC.test(url)) {
    return url
      .replace("{w}x{h}", px + "x" + px)
      .replace(/\d+x\d+(bb|cc|SC)?\./, px + "x" + px + "$1.");
  }
  if (!RESIZABLE.test(url)) return url;
  const base = url.split(/[=?]/)[0];
  return `${base}=w${px}-h${px}-l90-rj`;
}

/** A JioSaavn CDN artwork at one of its ladder sizes. */
export function saavnAtPixels(url: string, px = 500): string {
  if (!url) return "";
  return url
    .replace(/^http:\/\//i, "https://")
    .replace(
      /([-_])(?:50x50|150x150|500x500)(?=\.\w+(?:\?|$))/,
      "$1" + px + "x" + px,
    );
}

// Keep the original image as a fallback. Some CDNs reject hotlinked size variants.
export function artworkSources(
  url: string,
  size: number,
  original?: string | null,
  videoId?: string,
  originalFirst = false,
) {
  const resize = RESIZABLE.test(url) && !/=w(\d+)-h(?!\1(?:-|$))\d+/.test(url);
  const hd = originalFirst && !resize ? url : sizedArtwork(url, size);
  const video =
    videoId && /^[\w-]{11}$/.test(videoId)
      ? "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg"
      : "";
  const standard = url.replace(
    /\/(maxresdefault|sddefault)\.(webp|jpg)(?:\?.*)?$/i,
    "/hqdefault.$2",
  );
  const proxy = (u: string) =>
    /^https?:\/\//i.test(u) ? "/api/img?url=" + encodeURIComponent(u) : "";
  return [
    ...new Set(
      [
        hd,
        originalFirst ? url : "",
        proxy(hd),
        original || "",
        url,
        standard,
        video,
        proxy(original || url),
        proxy(video),
      ].filter(Boolean),
    ),
  ];
}

/** Artwork belongs to the selected video or playlist row, even when audio is matched elsewhere. */
export function ownsArtwork(t: Track) {
  if (!t.thumb) return false;
  if (t.isVideo || t.isLive || t.mvVideoId === t.id) return true;
  if (isVideoThumbnail(t.thumb)) return false;
  return !!(t.source === "yt" || t.playlistItem || t.fromPlaylist || t.officialVideoId);
}
