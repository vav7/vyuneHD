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
  Music2,
  Shuffle,
  Repeat,
  Repeat1,
} from "lucide-react";
import { playerStore as player, subscribeProgress } from "@/store/player";
import { LyricsSource } from "./Options";
import { usePanel } from "./panel";
import { Art, Credits, go } from "./Music";
import { tap } from "./haptics";
import { LyricsSymbol, TransportSymbol } from "./PlayerSymbols";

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
function Timeline() {
  const input = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  useEffect(
    () =>
      subscribeProgress((cur, dur) => {
        const el = input.current;
        if (!el || dragging.current || !Number.isFinite(cur + dur)) return;
        const max = dur || player.current?.duration || 1;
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
      <input
        type="range"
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
          el.style.setProperty(
            "--progress",
            (100 * el.valueAsNumber) / Number(el.max) + "%",
          );
          if (!dragging.current) player.seek(el.valueAsNumber);
        }}
      />
    </div>
  );
}
export function Transport({ stage = false }: { stage?: boolean }) {
  const ui = usePanel();
  const t = player.current;
  const liked = t && player.isFavorite(t.id);
  const [volume, setVolume] = useState(false);
  return (
    <section
      aria-label="Now playing"
      data-player-pill={!stage || undefined}
      className={stage ? "stage-controls" : "vy-player mc-col-chrome"}
      data-playing-track={!!t}
    >
      <div className="vy-actions vy-transport">
        <button
          aria-label="Shuffle"
          aria-pressed={player.shuffle}
          onClick={() => player.toggleShuffle()}
        >
          <Shuffle />
        </button>
        <button aria-label="Previous" onClick={() => player.prev()}>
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
        <button aria-label="Next" onClick={() => player.next()}>
          <TransportSymbol name="next" />
        </button>
        <button
          aria-label="Repeat"
          aria-pressed={!!player.repeat}
          onClick={() => player.cycleRepeat()}
        >
          {player.repeat === 2 ? <Repeat1 /> : <Repeat />}
        </button>
      </div>
      <div className="vy-now">
        {stage ? (
          <div className="stage-name">
            <strong>{t && <SongTitle track={t} />}</strong>
            {t && <Credits track={t} />}
          </div>
        ) : (
          <div className="mini-credit">
            <button
              className="vy-info"
              disabled={!t}
              aria-label={"Open full screen player"}
              onClick={() => player.setFullscreen(!player.fullscreen)}
            >
              <span className="vy-cover">
                {t ? <Art item={t} size={120} /> : <Music2 />}
              </span>
            </button>
            <strong>{t ? <SongTitle track={t} /> : "Nothing playing"}</strong>
            {t ? <Credits track={t} /> : <small>Choose a song</small>}
          </div>
        )}
        <Timeline />
      </div>
      <div className="vy-actions vy-right">
        <button
          aria-label="Favorite"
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
        {(stage ? ui.lyrics && !ui.sidePanel : ui.sidePanel === "lyrics") && (
          <LyricsSource />
        )}
        {
          <button
            aria-label="Lyrics"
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
          onMouseLeave={(e) => {
            if (!e.currentTarget.matches(":focus-within")) setVolume(false);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setVolume(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setVolume(false);
            }
          }}
        >
          <button
            aria-label="Volume"
            aria-expanded={volume}
            onClick={player.toggleMute}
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
                className="vy-volume-popup vy-pane"
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                <button aria-label="Mute" onClick={player.toggleMute}>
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
                <input
                  type="range"
                  style={{
                    backgroundSize:
                      (player.muted ? 0 : player.volume * 100) + "% 100%",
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
