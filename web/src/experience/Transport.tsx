import { Range, ActionGroup } from "./Signature";
import { playerSpring } from "./motion";
import { AnimatePresence, motion } from "motion/react";
import type { Track } from "@/lib/types";
import { useEffect, useRef, useState } from "react";
import {
  Star,
  Volume,
  Volume1,
  Volume2,
  VolumeX,
  List,
  VyuneMark,
  Shuffle,
  Repeat,
  Repeat1,
} from "@/components/icons/SfIcons";
import { playerStore as player, subscribeProgress } from "@/store/player";
import { LyricsSource } from "./Options";
import { usePanel } from "./panel";
import { Art, Credits, go } from "./Music";
import { tap } from "./haptics";
import { LyricsSymbol, TransportSymbol } from "@/components/icons/SfIcons";

import { albumLink } from "@/components/music/links";
import { albumTitle } from "@/lib/types";

function SongTitle({ track }: { track: Track }) {
  const href = albumLink(track);
  return (
    <a
      className="song-link"
      href={href}
      title={albumTitle(track) || track.title}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
          return;
        event.preventDefault();
        if (player.fullscreen) player.setFullscreen(false);
        go(href);
      }}
    >
      {track.title}
    </a>
  );
}
function stamp(seconds: number) {
  const n = Math.max(0, Math.floor(seconds));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
function Timeline() {
  const elapsed = useRef<HTMLSpanElement>(null),
    remaining = useRef<HTMLSpanElement>(null);
  function paint(cur: number, dur: number) {
    const a = stamp(cur),
      b = "-" + stamp(Math.ceil(dur - cur));
    if (elapsed.current && elapsed.current.textContent !== a)
      elapsed.current.textContent = a;
    if (remaining.current && remaining.current.textContent !== b)
      remaining.current.textContent = b;
  }
  const input = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  useEffect(
    () =>
      subscribeProgress((cur, dur) => {
        const el = input.current;
        if (!el || dragging.current || !Number.isFinite(cur + dur)) return;
        const max = dur || player.current?.duration || 1;
        paint(cur, max);
        if (el.max !== String(max)) el.max = String(max);
        const next = Math.round(cur * 10) / 10;
        if (next === el.valueAsNumber && el.dataset.duration === el.max) return;
        el.dataset.duration = el.max;
        el.value = String(next);
        el.style.setProperty(
          "--progress",
          Math.min(100, (100 * cur) / max) + "%",
        );
      }),
    [],
  );
  return (
    <div className="vy-time">
      <span ref={elapsed}>0:00</span>
      <Range
        role="slider"
        ref={input}
        aria-label="Playback position"
        defaultValue="0"
        min="0"
        step="0.1"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        onLostPointerCapture={(e) => {
          if (dragging.current) {
            dragging.current = false;
            player.seek(e.currentTarget.valueAsNumber);
            tap();
          }
        }}
        onChange={(e) => {
          const el = e.currentTarget;
          paint(el.valueAsNumber, Number(el.max));
          el.style.setProperty(
            "--progress",
            (100 * el.valueAsNumber) / Number(el.max) + "%",
          );
          if (!dragging.current) player.seek(el.valueAsNumber);
        }}
      />
      <span ref={remaining}>-0:00</span>
    </div>
  );
}
function ScrollingCredits({ track }: { track: Track }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = frame.current!;
    const line = box.firstElementChild as HTMLElement;
    const observer = new ResizeObserver(() => {
      const distance = Math.ceil(line.scrollWidth - box.clientWidth);
      box.dataset.scroll = String(distance > 1);
      line.style.setProperty("--offset", -distance + "px");
      line.style.setProperty("--travel", Math.max(5, distance / 26 + 3) + "s");
    });
    observer.observe(box);
    observer.observe(line);
    return () => observer.disconnect();
  }, []);
  return <div className="credit-window" ref={frame}><Credits track={track} /></div>;
}

export function Transport({ stage = false }: { stage?: boolean }) {
  const ui = usePanel();
  const t = player.current;
  const liked = t && player.isFavorite(t.id);
  const volumeDrag = useRef(false);
  const [preview, setPreview] = useState(false);
  const [volume, setVolume] = useState(false);
  return (
    <section
      aria-label="Now playing"
      data-player-pill={!stage || undefined}
      className={stage ? "stage-controls" : "vy-player mc-col-chrome"}
      data-playing-track={!!t}
    >
      <ActionGroup layoutId="vy-active-controls">
        <button
          disabled={!t} aria-label="Shuffle"
          aria-pressed={player.shuffle}
          onClick={() => player.toggleShuffle()}
        >
          <Shuffle />
        </button>
        <button disabled={!t} aria-label="Previous" onClick={() => player.prev()}>
          <TransportSymbol name="previous" />
        </button>
        <button
          aria-label={player.playing ? "Pause" : "Play"}
          className="vy-play"
          disabled={!t}
          onClick={() => {
            tap();
            player.toggle();
          }}
        >
          <TransportSymbol name={player.playing ? "pause" : "play"} />
        </button>
        <button disabled={!t} aria-label="Next" onClick={() => player.next()}>
          <TransportSymbol name="next" />
        </button>
        <button
          disabled={!t} aria-label="Repeat"
          aria-pressed={!!player.repeat}
          onClick={() => player.cycleRepeat()}
        >
          {player.repeat === 2 ? <Repeat1 /> : <Repeat />}
        </button>
      </ActionGroup>
      <div className="vy-now">
        {stage ? (
          <motion.div layoutId="vy-active-meta" transition={playerSpring} className="stage-name">
            <strong>{t && <SongTitle track={t} />}</strong>
            {t && <Credits track={t} />}
          </motion.div>
        ) : (
          <div className="mini-credit">
            <button
              className="vy-info"
              onPointerEnter={event => {
                if (event.pointerType === "mouse" && matchMedia("(min-width:900px)").matches) setPreview(true);
              }}
              onPointerLeave={() => setPreview(false)}
              onFocus={event => setPreview(event.currentTarget.matches(":focus-visible"))}
              onBlur={() => setPreview(false)}
              disabled={!t}
              aria-label={"Open full screen player"}
              onClick={() => player.setFullscreen(!player.fullscreen)}
            >
              <motion.span layoutId="vy-active-art" transition={playerSpring} style={{ borderRadius: 8 }} className="vy-cover">
                {t ? <Art item={t} size={120} /> : <VyuneMark />}
              </motion.span>
              {t && !player.fullscreen && preview && <span className="cover-preview" aria-hidden="true">
                <span className="vy-cover"><Art item={t} size={480} /></span>
                <strong>{t.title}</strong>
                <small>{t.artists.join(", ")}</small>
              </span>}
            </button>
            <motion.div layoutId="vy-active-meta" transition={playerSpring} className="mini-meta">
              <strong>{t ? <><SongTitle track={t} />{t.explicit && <sup className="explicit">E</sup>}</> : "Nothing playing"}</strong>
              {t ? <ScrollingCredits key={t.id} track={t} /> : <small>Choose a song</small>}
            </motion.div>
          </div>
        )}
        <Timeline />
      </div>
      <div className="vy-actions vy-right" data-volume={volume}>
        <button
          disabled={!t} aria-label="Favorite"
          aria-pressed={!!liked}
          onClick={() => {
            if (t) {
              tap();
              player.toggleFavorite(t);
            }
          }}
        >
          <Star fill={liked ? "currentColor" : "none"} />
        </button>
        <LyricsSource />
        {
          <button
            disabled={!t} aria-label="Lyrics"
            aria-pressed={
              stage
                ? ui.lyrics && ui.sidePanel !== "up-next"
                : ui.sidePanel === "lyrics"
            }
            onClick={() => ui.toggleSidePanel("lyrics")}
          >
            <LyricsSymbol />
          </button>
        }
        <button
          aria-label="Queue"
          aria-pressed={ui.sidePanel === "up-next"}
          onClick={() => ui.toggleSidePanel("up-next")}
        >
          <List />
        </button>
        <div
          className="vy-volume"
          onMouseEnter={() => setVolume(true)}
          onFocus={() => setVolume(true)}
          onMouseLeave={() => {
            if (!volumeDrag.current) setVolume(false);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setVolume(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.querySelector("button")?.focus({ preventScroll: true });
              setVolume(false);
            }
          }}
        >
          <button
            aria-label="Volume"
            aria-expanded={volume}
            aria-pressed={player.muted}
            onClick={() => { setVolume(true); player.toggleMute(); }}
          >
            {player.muted || !player.volume ? (
              <VolumeX />
            ) : player.volume < 0.33 ? (
              <Volume />
            ) : player.volume < 0.67 ? (
              <Volume1 />
            ) : (
              <Volume2 />
            )}
          </button>
          <AnimatePresence>
            {volume && (
              <motion.div
                className="inline-volume"
                initial={{ opacity: 0, scaleX: 0 }}
                animate={{ opacity: 1, scaleX: 1 }}
                exit={{ opacity: 0, scaleX: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <Range
                  style={{
                    backgroundSize:
                      (player.muted ? 0 : player.volume * 100) + "% 100%",
                  }}
                  onPointerDown={(event) => {
                    volumeDrag.current = true;
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onLostPointerCapture={(event) => {
                    volumeDrag.current = false;
                    if (!event.currentTarget.closest(".vy-volume")?.matches(":hover")) setVolume(false);
                  }}
                  aria-label="Volume level"
                  min="0"
                  max="1"
                  step=".01"
                  value={player.muted ? 0 : player.volume}
                  onChange={(e) => player.setVolume(e.target.valueAsNumber)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
