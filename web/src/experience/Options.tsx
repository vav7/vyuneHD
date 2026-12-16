import { useSyncExternalStore, useRef, useState, useEffect } from "react";
import { Ellipsis } from "lucide-react";

type Options = {
  mv: string | null;
  lineMotion: "staggered" | "uniform" | "instant";
  noBlur: boolean;
  offset: number;
  translationMode: "replace" | "subtitle";
};
let state: Options = {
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
export function More({
  id,
  lyrics,
  fullscreen,
}: {
  id: string;
  lyrics: boolean;
  fullscreen: boolean;
}) {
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
  return (
    <div
      ref={root}
      className="player-options"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        aria-label="More"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis />
      </button>
      {open && (
        <div className="vy-pane more-sheet">
          {fullscreen && (
            <label>
              Cover
              <select
                value={prefs.mv === id ? "mv" : "art"}
                onChange={(e) => {
                  change({ mv: e.target.value === "mv" ? id : null });
                  setOpen(false);
                }}
              >
                <option value="art">Art</option>
                <option value="mv">Music video</option>
              </select>
            </label>
          )}
          <label>
            Line motion
            <select
              value={prefs.lineMotion}
              onChange={(e) =>
                change({ lineMotion: e.target.value as Options["lineMotion"] })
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
                  translationMode: e.target.value as Options["translationMode"],
                })
              }
            >
              <option value="subtitle">Subtitle</option>
              <option value="replace">Replace</option>
            </select>
          </label>
          {lyrics &&
            ["translation", "romanization"].map((name) => (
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
        </div>
      )}
    </div>
  );
}
