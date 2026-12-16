import "@uimaxbai/am-lyrics/am-lyrics.js";
import { AmLyrics } from "@uimaxbai/am-lyrics/react";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import { api } from "@/lib/api";
import { albumTitle, type Track } from "@/lib/types";
import { audio, playerStore as p } from "@/store/player";
import { ensureIndicFonts } from "@/lib/fonts";
import { useOptions } from "./Options";

const font =
  "'MC SF Pro Display', 'SF Pro Rounded', 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Inter Variable', 'Inter', system-ui, sans-serif";
export function Lyrics({ track }: { track: Track }) {
  const prefs = useOptions();
  return <LyricsView key={prefs.source} track={track} />;
}
function LyricsView({ track }: { track: Track }) {
  const prefs = useOptions();
  const q = useQuery({
    queryKey: [
      "waterfall-v3",
      prefs.source,
      track.source,
      track.id,
      track.duration,
    ],
    queryFn: ({ signal }) =>
      api.lyrics(track, { source: prefs.source }, signal),
    refetchInterval: (q) =>
      q.state.data?.upgrading && q.state.dataUpdateCount < 22 ? 1200 : false,
    retry: false,
  });
  const [fallback, setFallback] = useState(false);
  const ref = useRef<ComponentRef<typeof AmLyrics>>(null);
  // The Lit element starts its lookup on connection. Attach it only after
  // the React wrapper has committed its TTML or recording identifiers.
  const [mount] = useState(() => document.createElement("div"));
  const host = useRef<HTMLDivElement>(null);
  const sheet = q.data?.primary;
  const ttml = q.data?.ttml;
  const playing = p.playing;
  useLayoutEffect(() => {
    if (!host.current) return;
    mount.style.display = "contents";
    host.current.append(mount);
    return () => mount.remove();
  }, [mount, q.isPending, fallback, !!ttml]);
  useEffect(ensureIndicFonts, []);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let frame = 0;
    const update = () => {
      node.currentTime = Math.max(0, audio.currentTime * 1000 + prefs.offset);
    };
    const tick = () => {
      update();
      if (playing) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    audio.addEventListener("seeked", update);
    return () => {
      cancelAnimationFrame(frame);
      audio.removeEventListener("seeked", update);
    };
  }, [playing, prefs.offset, q.isPending, ttml, fallback]);
  useEffect(() => {
    const root = ref.current?.shadowRoot;
    if (!root) return;
    // Lock the Lit container itself so resizing the column cannot switch presets.
    const styles = document.createElement("style");
    styles.textContent =
      '.lyrics-footer{opacity:var(--credit-opacity,1)!important;pointer-events:var(--credit-events,auto)!important;transition:opacity 280ms ease!important}.lyrics-container{--lyplus-font-size-base:var(--vy-size)!important;--am-lyrics-line-spacing:var(--vy-spacing)!important;--am-lyrics-line-height:1.22!important}.lyrics-line:not(.lyrics-footer),.lyrics-line-container p,.lyrics-footer b{font-weight:700!important;font-synthesis:none;letter-spacing:-.022em}button[aria-label="Toggle translation"],button[aria-label="Toggle romanization"]{display:none!important}';
    root.append(styles);
    const nodeLoading = () => !!root.querySelector(".skeleton-line");
    const check = () => {
      if (
        !nodeLoading() &&
        !ttml &&
        sheet?.lines.length &&
        root.querySelector(".no-lyrics")
      )
        setFallback(true);
    };
    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      styles.remove();
    };
  }, [q.isPending, ttml, sheet]);
  if (q.isPending) return <p role="status">Finding lyrics…</p>;
  if (prefs.source && !sheet && !ttml)
    return <p role="status">No lyrics from this source. Try Automatic.</p>;
  const artist = track.artists.join(", ");
  const input = ttml
    ? { ttml }
    : {
        isrc: track.isrc || sheet?.isrc || undefined,
        musicId: track.appleMusicId || undefined,
        spotifyId: track.spotifyId || undefined,
        songTitle: track.title,
        songArtist: artist,
        songAlbum: albumTitle(track),
        songDurationMs: track.duration * 1000,
        query: track.title + " " + artist,
      };
  return (
    <div className="vy-lyrics" ref={host}>
      {(fallback || prefs.source) && !ttml ? (
        <div className="plain-lyrics">
          {sheet?.lines.map((line, i) => (
            <p
              key={i}
              onClick={() => {
                if (sheet.isSynced) p.seek(line.timestamp / 1000);
              }}
            >
              {line.text.map((t) => t.text).join("")}
            </p>
          ))}
        </div>
      ) : (
        createPortal(
          <AmLyrics
            ref={ref}
            {...input}
            paused={!playing}
            interpolate
            autoScroll
            autoSnapAfterScroll
            lineMotion={prefs.lineMotion}
            noBlur={prefs.noBlur}
            translationMode={prefs.translationMode}
            fontFamily={font}
            highlightColor="#ffffff"
            onLineClick={(e) =>
              p.seek(
                (e as CustomEvent<{ timestamp: number }>).detail.timestamp /
                  1000,
              )
            }
          />,
          mount,
        )
      )}
      {(ttml || fallback || prefs.source) && sheet && (
        <small className="lyric-source">{sheet.source}</small>
      )}
    </div>
  );
}
