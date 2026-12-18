import { BackgroundContext, Ambient } from "./experience/Ambient";
import { Skeleton } from "./experience/Skeleton";
import { createPortal } from "react-dom";
import {
  forwardRef, lazy,
  useCallback,
  useLayoutEffect,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import { useIsPresent, AnimatePresence, motion, MotionConfig, LayoutGroup } from "motion/react";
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

const Route = forwardRef<HTMLDivElement, {children: React.ReactNode}>(({children}, ref) => {
  const active = useIsPresent();
  return <motion.div ref={ref} inert={!active} className="route-content"
    initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
    exit={{opacity:0,y:-4,pointerEvents:"none"}}
    transition={{duration:.24,ease:[.22,1,.36,1]}}>
    {children}
  </motion.div>;
});

export default function App() {
  const p = usePlayer();
  const [url, setUrl] = useState(location.pathname + location.search);
  const [art, setArt] = useState<{ path: string; src: string | null }>();
  const [panel, setPanel] = useState<Panel | null>(null);

  const main = useRef<HTMLElement>(null);
  const queueScroll = useRef(0);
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
  const setPageArt = useCallback((src?: string | null) => location.pathname === path && setArt({ path, src: src ?? null }), [path]);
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
        !document.querySelector("[role=menu],.vy-dialog:not(dialog),dialog[open]")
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
    const scroller = main.current!;
    const plane = document.getElementById("artist-plane")!;
    const target = Number(history.state?.scrollTop) || 0;
    let persistTimer = 0;
    const fade = () => {
      const opacity = Math.max(0, 1 - scroller.scrollTop / Math.max(1, scroller.clientHeight));
      plane.style.opacity = String(opacity);
      plane.style.visibility = opacity ? "visible" : "hidden";
    };
    const restore = () => {
      scroller.scrollTop = target;
      if (scroller.scrollTop >= target) observer.disconnect();
      fade();
    };
    const observer = new ResizeObserver(restore);
    if (scroller.lastElementChild) observer.observe(scroller.lastElementChild);
    const cancel = () => observer.disconnect();
    const scroll = () => {
      fade();
      clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => {
        if (url === location.pathname + location.search)
          history.replaceState({...history.state, scrollTop: scroller.scrollTop}, "");
      }, 120);
    };
    scroller.addEventListener("scroll", scroll);
    scroller.addEventListener("wheel", cancel);
    scroller.addEventListener("touchstart", cancel);
    restore();
    return () => {
      cancel();
      clearTimeout(persistTimer);
      scroller.removeEventListener("scroll", scroll);
      scroller.removeEventListener("wheel", cancel);
      scroller.removeEventListener("touchstart", cancel);
    };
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
            <div id="artist-plane" aria-hidden="true" />
            <Ambient src={art?.path === path ? art.src : track?.thumb} />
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
              <AnimatePresence initial={false} mode="popLayout">
                <Route key={path}>
                  <BackgroundContext.Provider value={setPageArt}>
                    <Suspense fallback={<Skeleton />}><Catalog path={path} /></Suspense>
                  </BackgroundContext.Provider>
                </Route>
              </AnimatePresence>
            </main>
            <AnimatePresence mode="popLayout">
              {panel && !full && (
                <motion.aside
                  key={panel}
                  className="vy-panel vy-pane"
                  onScrollCapture={event => {
                    if (panel === "up-next" && event.target instanceof HTMLElement && event.target.matches(".vy-list"))
                      queueScroll.current = event.target.scrollTop;
                  }}
                  initial={{ x: "110%" }}
                  animate={{ x: 0 }}
                  exit={{ x: "110%", pointerEvents: "none" }} transition={{duration: .29}}
                >
                  <header>
                    <h2>{panel === "lyrics" ? "Lyrics" : "Up next"}</h2>
                    {panel === "up-next" && !!p.queue.length && <button className="clear-queue" onClick={() => p.clearQueue()}>Clear</button>}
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
                    p.queue.length ? <Suspense fallback={<Skeleton />}><Tracks tracks={p.queue} queue initialScroll={queueScroll.current} /></Suspense>
                      : <p className="vy-empty">Your queue is empty.</p>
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
                  <Suspense fallback={<button className="stage-loading" onClick={() => p.setFullscreen(false)}>Close player</button>}>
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
