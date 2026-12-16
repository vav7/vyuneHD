import { liveTrack } from "@/lib/types";
import { playerStore } from "@/store/player";
import { useRef, useState, useEffect } from "react";
import { Check, Ellipsis } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { change, useOptions } from "@/store/preferences";

export function LyricsSource() {
  const prefs = useOptions();
  const live = playerStore.current && liveTrack(playerStore.current);
  const [sources, showSources] = useState(false);
  const [open, setOpen] = useState(false);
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
        }
      }}
    >
      <button
        title="Lyrics Source"
        aria-label="Lyrics options"
        className="source-pill"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis size={20} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            key={sources ? "providers" : "controls"}
            className={
              "vy-pane more-sheet" + (sources ? " provider-sheet" : "")
            }
            transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
          >
            {sources && !live ? (
              <>
                <strong>Lyrics Source</strong>
                <div className="source-list">
                  {" lyricsplus lrc.red betterlyrics-ttml betterlyrics-qq betterlyrics-kugou musixmatch lrcmux soda petitlyrics megalobiz qq lrclib unison amll bini netease kugou yt"
                    .split(" ")
                    .map((id) => (
                      <button
                        key={id}
                        aria-pressed={prefs.source === id}
                        onClick={() => {
                          change({ source: id });
                          setOpen(false);
                        }}
                      >
                        {id || "Automatic"}
                        <small>
                          {!id
                            ? "Best available"
                            : /ttml|amll|lyricsplus/.test(id)
                              ? "Syllable"
                              : /^(yt|megalobiz|unison)$/.test(id)
                                ? "Line"
                                : "Word"}
                        </small>
                        {prefs.source === id && <Check size={16} />}
                      </button>
                    ))}
                </div>
              </>
            ) : (
              <>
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
