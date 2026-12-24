import { useQuery } from "@tanstack/react-query";
import { lyricsQuery } from "@/lib/lyricsQuery";
import { exactCaptions, type Track } from "@/lib/types";
import { playerStore } from "@/store/player";
import { useRef, useState, useEffect } from "react";
import { Check, Ellipsis } from "@/components/icons/SfIcons";
import { AnimatePresence, motion } from "motion/react";

import { change, useOptions } from "@/store/preferences";

export function LyricsSource() {
  const track = playerStore.current;
  return track ? <TrackOptions key={track.id} track={track} /> : null;
}

function TrackOptions({ track }: { track: Track }) {
  const prefs = useOptions();
  const live = exactCaptions(track);
  const [sources, showSources] = useState(false);
  const [open, setOpen] = useState(false);
  const automatic = useQuery({ ...lyricsQuery(track), enabled: open && !live });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  useEffect(() => {
    if (!open) {
      showSources(false);
      return;
    }
    function place() {
      const el = root.current;
      if (!el) return;
      const right = el.getBoundingClientRect().right;
      const width = Math.min(300, innerWidth * 0.86);
      el.style.setProperty(
        "--sheet-right",
        Math.min(0, right - width - 12) + "px",
      );
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);
  return (
    <div
      ref={root}
      className="player-options"
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          root.current?.querySelector("button")?.focus();
        }
      }}
    >
      <button
        title="Player options"
        aria-label="Player options"
        className="source-pill"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis size={20} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="group" aria-label="Player options"
            key={sources ? "providers" : "controls"}
            className={
              "vy-pane more-sheet" + (sources ? " provider-sheet" : "")
            }
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
          >
            {sources && !live ? (
              <>
                <strong>Lyrics Source</strong>
                <div className="source-list">
                  {[{id:"", label:"Automatic", sync:""}, ...(automatic.data?.available || [])]
                    .map(({id, label, sync}) => (
                      <button
                        key={id}
                        aria-pressed={prefs.source === id}
                        onClick={() => {
                          change({ source: id });
                          setOpen(false);
                        }}
                      >
                        {label}
                        {sync && <small>{sync}</small>}
                        {prefs.source === id && <Check size={16} />}
                      </button>
                    ))}
                </div>
              </>
            ) : (
              <>
                <div className="compact-actions">
                  <button onClick={()=>playerStore.toggleFavorite(track)}>{playerStore.isFavorite(track.id) ? "Remove from Favorites" : "Add to Favorites"}</button>
                  <button aria-pressed={playerStore.shuffle} onClick={()=>playerStore.toggleShuffle()}>Shuffle</button>
                  <button aria-pressed={!!playerStore.repeat} onClick={()=>playerStore.cycleRepeat()}>Repeat {playerStore.repeat===2 ? "one" : ""}</button>
                </div>
                <button disabled={!!live} onClick={() => showSources(true)}>
                  Lyrics Source ·{" "}
                  {live ? "YouTube captions" : prefs.source || "Automatic"}
                </button>
                <div className="line-options">
                  {(["staggered", "uniform", "instant"] as const).map(
                    (lineMotion) => (
                      <button
                        key={lineMotion}
                        aria-pressed={prefs.lineMotion === lineMotion}
                        onClick={() => change({ lineMotion })}
                      >
                        {lineMotion}
                      </button>
                    ),
                  )}
                </div>
                {(["liveArtwork", "noBlur"] as const).map((key) => (
                  <button
                    key={key}
                    role="switch"
                    aria-checked={prefs[key]}
                    onClick={() => change({ [key]: !prefs[key] })}
                  >
                    {key === "liveArtwork" ? "Live Artwork" : "Disable blur"}
                    <i />
                  </button>
                ))}
                <label>
                  Sync {prefs.offset} ms
                  <input
                    type="range"
                    min="-3000"
                    max="3000"
                    step="50"
                    value={prefs.offset}
                    onChange={(e) => change({ offset: e.target.valueAsNumber })}
                  />
                </label>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
