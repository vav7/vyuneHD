import { OpticalGlass } from "./OpticalGlass";
import { Range, ActionGroup } from "./Signature";
import { playerSpring, useDesktopSalon } from "./motion";
import { AnimatePresence, motion } from "motion/react";
import type { Track } from "@/lib/types";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { LyricsSource, StageOptions } from "./Options";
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

export function Transport({ stage = false, salon=false, salonViews, salonQueue, salonLyric }: { stage?: boolean; salon?:boolean;salonViews?:ReactNode;salonQueue?:ReactNode;salonLyric?:ReactNode }) {
  const wide = useDesktopSalon();
  const ui = usePanel();
  const t = player.current;
  const compactDock = !stage && wide;
  const idleDock = compactDock && !t;
  const liked = t && player.isFavorite(t.id);
  const dockRef=useRef<HTMLElement>(null);
  const volumeDrag = useRef(false);
  const [volume, setVolume] = useState(false);
  return (
    <section
      ref={stage?undefined:dockRef}
      aria-label="Now playing"
      data-player-pill={!stage || undefined}
      data-glass-host={!stage&&wide?true:undefined}
      data-vy-material={!stage&&wide?"dock":undefined}
      data-salon-transport={salon?"true":undefined}
      className={stage ? "stage-controls studio-controls" : "vy-player"}
      data-playing-track={!!t}
      data-dock-idle={idleDock || undefined}
    >
      {!stage&&wide&&<OpticalGlass kind="dock" hostRef={dockRef}/>}
      {salon&&<div className="salon-view-slot">{salonViews}</div>}
      <ActionGroup layoutId="vy-active-controls">
        {!salon&&<button
          disabled={!t} aria-label="Shuffle"
          aria-pressed={player.shuffle}
          onClick={() => player.toggleShuffle()}
        >
          <Shuffle />
        </button>}
        <button disabled={!t} aria-label="Previous" onClick={() => player.prev()}>
          <TransportSymbol name="previous" classic={stage} />
        </button>
        <button
          aria-label={player.playing ? "Pause" : "Play"}
          className="vy-play"
          data-glass-host={stage&&!salon?true:undefined}
          disabled={!t}
          onClick={() => {
            tap();
            player.toggle();
          }}
        >
          {stage&&!salon&&<OpticalGlass kind="primary"/>}
          <TransportSymbol name={player.playing ? "pause" : "play"} />
        </button>
        <button disabled={!t} aria-label="Next" onClick={() => player.next()}>
          <TransportSymbol name="next" classic={stage} />
        </button>
        {!salon&&<button
          disabled={!t} aria-label="Repeat"
          aria-pressed={!!player.repeat}
          onClick={() => player.cycleRepeat()}
        >
          {player.repeat === 2 ? <Repeat1 /> : <Repeat />}
        </button>}
      </ActionGroup>
      <div className="vy-now">
        {stage ? (
          <div className="studio-metadata">
            <motion.div layoutId="vy-active-meta" transition={playerSpring} className="stage-name">
              {salon&&player.sourceContext&&<small className="salon-context">Playing from {player.sourceContext.title||player.sourceContext.type}</small>}
              <strong>{t && <SongTitle track={t} />}</strong>
              {t && <Credits track={t} />}
            </motion.div>
            <div className="studio-title-actions">
              <button type="button" className="studio-favorite" data-vy-material={salon?"stage-native":undefined} aria-label="Favorite" disabled={!t} aria-pressed={!!liked} onClick={()=>{if(t){tap();player.toggleFavorite(t)}}}><Star size={22} selected={!!liked}/></button>
              <StageOptions key={t?.id} desktop={salon} track={t??undefined}/>
            </div>
          </div>
        ) : idleDock ? (
          <div className="dock-idle-mark" role="img" aria-label="Vyune — nothing playing"><VyuneMark /></div>
        ) : (
          <div className="mini-credit">
            <button
              className="vy-info"
              disabled={!t}
              aria-label={"Open full screen player"}
              onClick={() => player.setFullscreen(!player.fullscreen)}
            >
              <motion.span layoutId="vy-active-art" transition={playerSpring} style={{ borderRadius: 6 }} className="vy-cover">
                {t ? <Art item={t} size={120} /> : <VyuneMark />}
              </motion.span>
            </button>
            <motion.div layoutId="vy-active-meta" transition={playerSpring} className="mini-meta">
              <strong>{t ? <><SongTitle track={t} />{t.explicit && <sup className="explicit">E</sup>}</> : "Nothing playing"}</strong>
              {t ? <ScrollingCredits key={t.id} track={t} /> : <small>Choose a song</small>}
            </motion.div>
          </div>
        )}
        {salonLyric}
        {(!compactDock || stage) && <Timeline />}
      </div>
      {stage && <div className="studio-direct-volume">
        <button type="button" className="studio-mute" aria-label={player.muted?"Unmute":"Mute"} aria-pressed={player.muted} onClick={()=>player.toggleMute()}>{player.muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</button>
        <input type="range" className="studio-level" aria-label="Volume level" min="0" max="1" step=".01" style={{"--level":((player.muted?0:player.volume)*100)+"%"} as React.CSSProperties} value={player.muted?0:player.volume} onChange={e=>player.setVolume(e.target.valueAsNumber)}/>
        {salon&&<Volume2 aria-hidden="true" size={21}/>}
      </div>}
      {salon&&<div className="salon-footer">
        <div className="salon-behavior" data-vy-material="stage-control" role="group" aria-label="Playback behavior" data-glass-host>
          <OpticalGlass kind="salon-control"/>
          <button type="button" aria-label="Shuffle" aria-pressed={player.shuffle} disabled={!t} onClick={()=>player.toggleShuffle()}><Shuffle/></button>
          <button type="button" aria-label="Repeat" aria-pressed={!!player.repeat} disabled={!t} onClick={()=>player.cycleRepeat()}>{player.repeat===2?<Repeat1/>:<Repeat/>}</button>
          <button type="button" aria-label="AutoPlay" aria-pressed={player.autoDj} onClick={()=>player.setAutoDj(!player.autoDj)}><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" aria-hidden="true"><path d="M16 16c-2.5-3.8-4.8-7-8.4-7a7 7 0 0 0 0 14c3.6 0 5.9-3.2 8.4-7s4.8-7 8.4-7a7 7 0 0 1 0 14c-3.6 0-5.9-3.2-8.4-7Z"/></svg></button>
        </div>
        {salonQueue}
      </div>}
      {!stage && <div className="vy-actions vy-right" data-volume={volume}>
        {!idleDock && <button
          disabled={!t} aria-label="Favorite"
          aria-pressed={!!liked}
          onClick={() => {
            if (t) {
              tap();
              player.toggleFavorite(t);
            }
          }}
        >
          <Star size={24} selected={!!liked} />
        </button>}

        {!idleDock &&
          <button
            disabled={!t} aria-label="Lyrics"
            aria-pressed={
              ui.sidePanel === "lyrics"
            }
            onClick={() => ui.toggleSidePanel("lyrics")}
          >
            <LyricsSymbol active={ui.sidePanel==="lyrics"} />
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
            onClick={() => setVolume(open => !open)}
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
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <button type="button" aria-label={player.muted ? "Unmute" : "Mute"} aria-pressed={player.muted} onClick={()=>player.toggleMute()}>{player.muted ? <VolumeX /> : <Volume />}</button>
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
                    void event;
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
        <LyricsSource />
      </div>}
    </section>
  );
}
