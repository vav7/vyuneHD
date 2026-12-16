import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { X } from "lucide-react";
import { GlassButton } from "@/experience/Glass";

import { usePlayer } from "@/store/player";

import { Catalog } from "./experience/Catalog";
import { go, Tracks } from "./experience/Music";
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
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const track = p.current;

  const [lyrics, setLyrics] = useState(
    () => localStorage.getItem("vy-view") !== "art",
  );
  function view(enabled: boolean) {
    setPanel(null);
    setLyrics(enabled);
    localStorage.setItem("vy-view", enabled ? "lyrics" : "art");
  }
  const path = url.split("?")[0];
  const full = !!track && p.fullscreen;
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
        if (p.fullscreen) p.setFullscreen(false);
        else setPanel(null);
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
  useEffect(() => {
    main.current?.scrollTo(0, 0);
  }, [url]);
  useEffect(() => {
    if (full) {
      if (panel === "lyrics") {
        view(true);
      }
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [full]);

  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ type: "spring", stiffness: 310, damping: 31 }}
    >
      <PanelContext.Provider
        value={{
          lyrics,
          sidePanel: panel,
          toggleSidePanel: (next) =>
            full && next === "lyrics"
              ? view(panel === "up-next" || !lyrics)
              : setPanel((old) => (old === next ? null : next)),
        }}
      >
        <div className="mc-frame">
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
              initial={{ opacity: 0.25, y: 5 }}
              transition={{ type: "spring", stiffness: 400, damping: 36 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <Catalog path={path} />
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
                    <X />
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
                  <Tracks tracks={p.queue} queue />
                )}
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
        <dialog
          ref={dialog}
          aria-label="Now Playing"
          onCancel={() => p.setFullscreen(false)}
        >
          {full && (
            <Suspense fallback={null}>
              <PlayerStage track={track} view={view} />
            </Suspense>
          )}
        </dialog>
      </PanelContext.Provider>
    </MotionConfig>
  );
}
