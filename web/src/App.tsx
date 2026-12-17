import { createPortal } from "react-dom";
import {
  lazy,
  useLayoutEffect,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion, MotionConfig, LayoutGroup } from "motion/react";
import X from "framework7-icons/react/esm/Xmark.js";
import { GlassButton } from "@/experience/Glass";

import { usePlayer } from "@/store/player";

const Catalog = lazy(() => import("./experience/Catalog").then(m => ({ default: m.Catalog })));
import { go } from "./experience/navigate";
const Tracks = lazy(() => import("./experience/Music").then(m => ({ default: m.Tracks })));
const Lyrics = lazy(() =>
  import("./experience/Lyrics").then((m) => ({ default: m.Lyrics })),
);
import { PanelContext, type Panel } from "./experience/panel";
const PlayerStage = lazy(() => import("./experience/PlayerStage"));
const Chrome = lazy(() =>
  import("./experience/Chrome").then((m) => ({ default: m.Chrome })),
);

export default function App() {
  const p = usePlayer();
  const [url, setUrl] = useState(location.pathname + location.search);
  const [panel, setPanel] = useState<Panel | null>(null);

  const main = useRef<HTMLElement>(null);
  const track = p.current;

  const [lyrics, setLyrics] = useState(
    () => localStorage.getItem("vy-view") !== "art",
  );
  function view(enabled: boolean, remember = true) {
    setPanel(null);
    setLyrics(enabled);
    if (remember) localStorage.setItem("vy-view", enabled ? "lyrics" : "art");
  }
  const path = url.split("?")[0];
  const full = !!track && p.fullscreen;
  // Warm the lazy stage while the mini-player is visible.
  useEffect(() => {
    if (track && !full) void import("./experience/PlayerStage").catch(() => {});
  }, [track?.id, full]);
  useEffect(() => {
    if (!track && p.fullscreen) p.setFullscreen(false);
  }, [track, p.fullscreen]);
  useEffect(() => {
    const route = () => {
      setUrl(location.pathname + location.search);
      setPanel(null);
      p.setFullscreen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector("[role=menu],.vy-dialog")
      ) {
        if (p.fullscreen) {
          e.preventDefault();
          p.setFullscreen(false);
        } else setPanel(null);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        go("/search");
      }
      if (e.code === "Space" && e.target === document.body) {
        e.preventDefault();
        p.toggle();
      }
    };
    window.addEventListener("popstate", route);
    window.addEventListener("vy-route", route);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("popstate", route);
      window.removeEventListener("vy-route", route);
      window.removeEventListener("keydown", key);
    };
  }, [p.fullscreen]);
  useLayoutEffect(() => {
    main.current?.scrollTo(0, 0);
  }, [url]);
  useEffect(() => {
    if (full) {
      if (panel === "lyrics") {
        view(true);
      }
      const previous = document.activeElement;
      return () => {
        if (previous instanceof HTMLElement)
          previous.focus({ preventScroll: true });
      };
    }
  }, [full]);

  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
    >
      <LayoutGroup>
        <PanelContext.Provider
          value={{
            view,
            lyrics,
            sidePanel: panel,
            toggleSidePanel: (next) =>
              full && next === "lyrics"
                ? view(panel === "up-next" || !lyrics)
                : setPanel((old) => (old === next ? null : next)),
          }}
        >
          <div className="mc-frame" inert={full}>
            <Suspense
              fallback={
                <div className="vy-nav vy-pane">
                  <div className="vy-brand">VYUNE</div>
                </div>
              }
            >
              <Chrome path={path} go={go} />
            </Suspense>
            <main id="scrollable-page" ref={main} className="mc-col-page">
              <motion.div
                className="route-content"
                key={url}
                initial={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                animate={{ opacity: 1 }}
              >
                <Suspense fallback={<div aria-busy="true" />}><Catalog path={path} /></Suspense>
              </motion.div>
            </main>
            <AnimatePresence>
              {panel && !full && (
                <motion.aside
                  className="vy-panel vy-pane"
                  initial={{ x: "110%" }}
                  animate={{ x: 0 }}
                  exit={{ x: "110%" }}
                >
                  <header>
                    <h2>{panel === "lyrics" ? "Lyrics" : "Up next"}</h2>
                    <GlassButton
                      aria-label="Close panel"
                      onClick={() => setPanel(null)}
                    >
                      <X aria-hidden width={24} height={24} />
                    </GlassButton>
                  </header>
                  {panel === "lyrics" ? (
                    track ? (
                      <Suspense fallback={<p>Finding lyrics…</p>}>
                        <Lyrics key={track.id} track={track} />
                      </Suspense>
                    ) : (
                      <p>Play a song to see lyrics.</p>
                    )
                  ) : (
                    <Suspense fallback={null}><Tracks tracks={p.queue} queue /></Suspense>
                  )}
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
          {createPortal(
            <AnimatePresence>
              {full && (
                <motion.div
                  className="stage-layer"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Now Playing"
                  key="stage"
                >
                  <motion.div
                    className="stage-scrim"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                  />
                  <Suspense fallback={null}>
                    <PlayerStage track={track} />
                  </Suspense>
                </motion.div>
              )}
            </AnimatePresence>,
            document.body,
          )}
        </PanelContext.Provider>
      </LayoutGroup>
    </MotionConfig>
  );
}
