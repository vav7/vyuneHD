import { useSyncExternalStore, useRef, useState, useEffect } from "react";
import { SlidersHorizontal } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

type Options = {
  source: string;
  mv: string | null;
  lineMotion: "staggered" | "uniform" | "instant";
  noBlur: boolean;
  offset: number;
  translationMode: "replace" | "subtitle";
};
let state: Options = {
  source: "",
  mv: null,
  lineMotion: "staggered",
  noBlur: false,
  offset: 0,
  translationMode: "subtitle",
};
const events = new EventTarget();
export function change(patch: Partial<Options>) {
  state = { ...state, ...patch };
  events.dispatchEvent(new Event("change"));
}
function subscribe(f: () => void) {
  events.addEventListener("change", f);
  return () => events.removeEventListener("change", f);
}
export const useOptions = () => useSyncExternalStore(subscribe, () => state);
export function LyricsSource() {
  const prefs = useOptions();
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
    if (!open) return;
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
        aria-label="Lyrics Source"
        className="source-pill"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>Source</span>
        <SlidersHorizontal size={16} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="vy-pane more-sheet"
            transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
          >
            <label>
              Lyrics source
              <select
                value={prefs.source}
                onChange={(e) => change({ source: e.target.value })}
              >
                <option value="">Automatic</option>
                {"lyricsplus lrc.red betterlyrics-ttml betterlyrics-qq betterlyrics-kugou musixmatch lrcmux soda petitlyrics megalobiz qq lrclib unison amll bini netease kugou yt"
                  .split(" ")
                  .map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Line motion
              <select
                value={prefs.lineMotion}
                onChange={(e) =>
                  change({
                    lineMotion: e.target.value as Options["lineMotion"],
                  })
                }
              >
                <option value="staggered">Staggered</option>
                <option value="uniform">Uniform</option>
                <option value="instant">Instant</option>
              </select>
            </label>
            <label>
              Disable blur
              <input
                type="checkbox"
                checked={prefs.noBlur}
                onChange={(e) => change({ noBlur: e.target.checked })}
              />
            </label>
            <label>
              Translation
              <select
                value={prefs.translationMode}
                onChange={(e) =>
                  change({
                    translationMode: e.target
                      .value as Options["translationMode"],
                  })
                }
              >
                <option value="subtitle">Subtitle</option>
                <option value="replace">Replace</option>
              </select>
            </label>
            {["translation", "romanization"].map((name) => (
              <button
                key={name}
                onClick={() => {
                  document
                    .querySelector("am-lyrics")
                    ?.shadowRoot?.querySelector<HTMLButtonElement>(
                      'button[aria-label="Toggle ' + name + '"]',
                    )
                    ?.click();
                  setOpen(false);
                }}
              >
                Toggle {name}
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
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
