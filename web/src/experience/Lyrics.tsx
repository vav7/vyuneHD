import "@uimaxbai/am-lyrics/am-lyrics.js";
import { AmLyrics } from "@uimaxbai/am-lyrics/react";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import {
  useMemo,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import { lyricsQuery } from "@/lib/lyricsQuery";
import { AnimatePresence, motion } from "motion/react";
import { liveTrack, albumTitle, type Track } from "@/lib/types";
import { subscribeProgress, audio, playerStore as p } from "@/store/player";
import { ensureIndicFonts } from "@/lib/fonts";
import { useOptions } from "@/store/preferences";

const font =
  "'MC SF Pro Display', 'SF Pro Rounded', 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Inter Variable', 'Inter', system-ui, sans-serif";
export function Lyrics({ track }: { track: Track }) {
  return <LyricsView key={track.id} track={track} />;
}
function LyricsView({ track }: { track: Track }) {
  const prefs = useOptions();
  const q = useQuery(lyricsQuery(track, prefs.source));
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
    // am-lyrics measures the footer offset to clamp scroll. Keep its empty
    // layout box in flow or the library thinks the song ends at pixel zero.
    styles.textContent = `
      .download-controls,.format-select,.lyrics-toolbar,.toolbar,
      button[aria-label*="Auto" i],button[aria-label*="Download" i],
      button[title*="Download" i],a[download],.skeleton-line,
      .lyrics-footer:has(a[href*="github"]) > *,
      button[aria-label="Toggle translation"],button[aria-label="Toggle romanization"] {
        display:none!important
      }
      .lyrics-footer {visibility:hidden;pointer-events:none;margin:0;padding:0;height:0}
      .lyrics-container:not(.is-unsynced) {padding-block:34cqh 66cqh}
      .lyrics-container {
        height:100%;overflow-y:auto;--lyrics-scroll-padding-top:34%!important;
        --lyplus-font-size-base:var(--vy-size)!important;
        --am-lyrics-line-spacing:var(--vy-spacing)!important;
        --am-lyrics-line-height:1.22!important
      }
      .lyrics-line:not(.lyrics-footer),.lyrics-line-container p {
        font-weight:700!important;font-synthesis:none;letter-spacing:-.022em
      }
    `;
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
    check();
    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      styles.remove();
    };
  }, [q.isPending, ttml, sheet]);
  const artist = track.artists.join(", ");
  const input = useMemo(
    () =>
      ttml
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
          },
    [track.id, ttml, ttml ? undefined : sheet?.isrc],
  );
  if (q.isPending) return <p role="status">Finding lyrics…</p>;
  if ((prefs.source || liveTrack(track)) && !sheet && !ttml)
    return (
      <p role="status">
        {liveTrack(track)
          ? "No timed captions for this performance."
          : "No lyrics from this source. Try Automatic."}
      </p>
    );
  return (
    <div className="vy-lyrics" ref={host}>
      {(fallback || prefs.source || liveTrack(track)) && !ttml ? (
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

const cues = [
  [
    "Bass first, vocals later",
    "Let the intro breathe",
    "Instruments taking the lead",
    "Setting the mood…",
    "Just the melody for now",
  ],
  [
    "Cue the vocals",
    "Get ready to sing",
    "Vocals incoming…",
    "Here come the words",
    "Take a breath…",
  ],
  [
    "Just the music for a second",
    "Let the beat carry it",
    "Breathe in the instrumental",
    "Riding the rhythm",
  ],
  ["Riding the outro", "Let it linger…", "Fading out"],
];
export function LyricStrip({ track }: { track: Track }) {
  const { source, offset } = useOptions();
  const sheet = useQuery(lyricsQuery(track, source)).data?.primary;
  const lines = useMemo(() => {
    if (!sheet?.isSynced || sheet.estimated) return;
    const vocals = sheet.lines.filter(
      (l) => !l.background && !l.section && Number.isFinite(l.timestamp),
    );
    return vocals.map((l, i) => {
      const limit =
        vocals[i + 1]?.timestamp ?? (track.duration * 1000 || Infinity);
      let end = l.timestamp;
      const text = l.text.map((w, j) => {
        const timestamp = Math.max(
          end,
          Number.isFinite(w.timestamp) ? w.timestamp : end,
        );
        const fallback = l.text[j + 1]?.timestamp || l.endtime;
        const until = w.endtime > timestamp ? w.endtime : fallback;
        end = Math.max(
          timestamp + 1,
          Math.min(
            limit,
            Number.isFinite(until) && until > timestamp
              ? until
              : timestamp + 350,
          ),
        );
        return { ...w, timestamp, endtime: end };
      });
      return {
        ...l,
        text,
        endtime: Math.min(
          limit,
          l.isWordSynced
            ? end
            : l.endtime > l.timestamp
              ? l.endtime
              : l.timestamp + 4000,
        ),
      };
    });
  }, [sheet, track.duration]);
  const [index, setIndex] = useState(-1);
  const lineRefs = useRef(new Map<number, HTMLDivElement>());
  const [cue, setCue] = useState("");
  useEffect(() => {
    if (!lines) return;
    function tick() {
      const time = audio.currentTime * 1000 + offset;
      if (!lines) return;
      const i = lines.findLastIndex(
        (l) => !l.background && !l.section && l.timestamp <= time,
      );
      const line = lines[i];
      const next =
        line && (line.endtime <= line.timestamp || time < line.endtime)
          ? i
          : -1;
      const upcoming = lines[i + 1];
      const gap = upcoming?.timestamp - (line?.endtime || 0);
      const left = upcoming?.timestamp - time;
      const kind =
        next >= 0
          ? -1
          : !upcoming
            ? line
              ? 3
              : -1
            : left <= 4500 && gap >= 2000
              ? 1
              : !line && gap > 5000
                ? 0
                : line && gap > 6000
                  ? 2
                  : -1;
      const choices = cues[kind];
      const message = choices
        ? choices[
            [...(track.id + i)].reduce(
              (h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0,
              0,
            ) % choices.length
          ]
        : "";
      if (message !== cue) setCue(message);

      if (next !== index) setIndex(next);
    }
    // Only schedule React updates at line and cue boundaries.
    let timer = 0;
    const schedule = () => {
      clearTimeout(timer);
      tick();
      if (audio.paused) return;
      const now = audio.currentTime * 1000 + offset;
      const i = lines.findLastIndex((l) => l.timestamp <= now);
      const upcoming = lines[i + 1]?.timestamp;
      const boundary = Math.min(
        ...[lines[i]?.endtime, upcoming - 4500, upcoming].filter(
          (t) => Number.isFinite(t) && t > now,
        ),
      );
      if (Number.isFinite(boundary))
        timer = window.setTimeout(
          schedule,
          Math.max(16, (boundary - now) / audio.playbackRate + 5),
        );
    };
    const events = ["playing", "pause", "seeked", "ratechange", "waiting"];
    schedule();
    events.forEach((event) => audio.addEventListener(event, schedule));
    const fills: string[] = [];

    const stop = subscribeProgress((cur) => {
      const time = cur * 1000 + offset;
      const active = lineRefs.current.get(index);
      const line = lines[index];
      if (active && line?.isWordSynced) {
        line.text.forEach((word, j) => {
          const progress =
            (time - word.timestamp) /
            Math.max(1, word.endtime - word.timestamp);
          const fill =
            progress < 0 ? "-15%" : Math.min(100, progress * 100) + "%";
          if (fills[j] === fill) return;
          fills[j] = fill;
          (active.children[j] as HTMLElement)?.style.setProperty(
            "--fill",
            fill,
          );
        });
      }
    });
    return () => {
      stop();
      clearTimeout(timer);
      events.forEach((event) => audio.removeEventListener(event, schedule));
    };
  }, [lines, offset, index, cue, track.id]);
  if (!lines) return null;
  const line = lines[index];
  return (
    <div className="lyric-strip">
      <AnimatePresence>
        {cue && (
          <motion.div
            className="instrumental"
            key={cue}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="currentColor"
              style={{ flexShrink: 0, overflow: "visible" }}
            >
              <path d="M9 5 21 2v14a4 3 0 1 1-2-2.6V7L11 9v10a4 3 0 1 1-2-2.6Z" />
            </svg>{" "}
            {cue}
          </motion.div>
        )}
        {line && (
          <motion.div
            key={index}
            ref={(el) => {
              if (el) lineRefs.current.set(index, el);
              else lineRefs.current.delete(index);
            }}
            dir="auto"
            initial={{ opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -7 }}
            transition={{ duration: 0.25 }}
          >
            {line.text.map((word, j) => (
              <span key={j} data-sweep={line.isWordSynced}>
                {word.text}
              </span>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
