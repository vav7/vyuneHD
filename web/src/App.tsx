import { fade } from "./experience/motion";
import { LoadingMusic } from "./experience/LoadingMusic";
import { createPortal } from "react-dom";
import {
  forwardRef, lazy,
  useLayoutEffect,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import { useReducedMotion, useIsPresent, AnimatePresence, LazyMotion, MotionConfig, LayoutGroup } from "motion/react";
import * as motion from "motion/react-m";
import { X } from "@/components/icons/SfIcons";
import { GlassButton } from "@/experience/Glass";

import { usePlayer, trackArtwork } from "@/store/player";
import { Ambient } from "./experience/Ambient";
import { useArtworkColor } from "@/lib/artworkColor";
import { useDesktopSalon } from "./experience/motion";

const Catalog = lazy(() => import("./experience/Catalog").then(m => ({ default: m.Catalog })));
import { go } from "./experience/navigate";
const Tracks = lazy(() => import("./experience/Music").then(m => ({ default: m.Tracks })));
const Lyrics = lazy(() =>
  import("./experience/Lyrics").then((m) => ({ default: m.Lyrics })),
);
import { PanelContext, type Panel } from "./experience/panel";
const loadAnimations = () => import("./experience/animationFeatures").then(m => m.default);
const importStage = () => import("./experience/PlayerStage");
const LazyStage = lazy(importStage);
let warmedStage: Awaited<ReturnType<typeof importStage>>["default"] | undefined;
const Chrome = lazy(() =>
  import("./experience/Chrome").then((m) => ({ default: m.Chrome })),
);

const Route = forwardRef<HTMLDivElement, {children: React.ReactNode}>(({children}, ref) => {
  const active = useIsPresent();
  return <motion.div ref={ref} inert={!active} className="route-content"
    initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
    exit={{opacity:0,y:-4,pointerEvents:"none"}}
    transition={fade}>
    {children}
  </motion.div>;
});

export default function App() {
  const p = usePlayer();
  const [url, setUrl] = useState(location.pathname + location.search);
  const [queueWidth, setQueueWidth] = useState(332);
  const [panel, setPanel] = useState<Panel | null>(null);

  const main = useRef<HTMLElement>(null);
  const queueScroll = useRef(0);
  const [phone,setPhone] = useState(() => matchMedia("(max-width:639px)").matches);
  useEffect(() => {
    const query = matchMedia("(max-width:639px)");
    const change = () => setPhone(query.matches);
    query.addEventListener("change",change);
    return () => query.removeEventListener("change",change);
  }, []);
  const track = p.current;
  const libraryPalette=useArtworkColor(track?trackArtwork(track):null)?.palette;

  const [lyrics, setLyrics] = useState(
    () => localStorage.getItem("vy-view") === "lyrics",
  );
  function view(enabled: boolean, remember = true) {
    setPanel(null);
    setLyrics(enabled);
    if (remember) localStorage.setItem("vy-view", enabled ? "lyrics" : "art");
  }
  const path = url.split("?")[0];
  const full = !!track && p.fullscreen;
  const desktopSalon=useDesktopSalon();
  const reduced = useReducedMotion();
  const [stageCycle, setStageCycle] = useState(0);
  const stageOpen = useRef(full);
  useLayoutEffect(() => { stageOpen.current = full; }, [full]);
  const sheet = phone && !!panel && !full;
  useLayoutEffect(() => {
    if (!sheet) return;
    const frame = main.current?.parentElement;
    const chrome = frame?.querySelectorAll<HTMLElement>(".vy-nav,.vy-player,main");
    chrome?.forEach(node => node.inert = true);
    frame?.querySelector<HTMLButtonElement>(".vy-panel [aria-label='Close panel']")?.focus({preventScroll:true});
    return () => {
      chrome?.forEach(node => node.inert = false);
      frame?.querySelector<HTMLButtonElement>(".vy-player [aria-label='Queue']")?.focus({preventScroll:true});
    };
  }, [sheet]);
  // Use the resolved component directly on warm opens to avoid a Suspense delay.
  const PlayerStage = warmedStage ?? LazyStage;
  useEffect(() => {
    if (track && !full) void importStage().then(module => { warmedStage = module.default; }).catch(() => {});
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
        !document.querySelector("[role=menu],.more-sheet,.studio-options-popup,.vy-dialog:not(dialog),dialog[open]")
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
    const frame = scroller.parentElement!;
    let anchor = target;
    frame.removeAttribute("data-condensed");
    const scroll = () => {
      const y = Math.max(0, scroller.scrollTop);
      const condensed = frame.hasAttribute("data-condensed");
      if (frame.inert || document.querySelector("input:active,[role=menu],[role=dialog],.vy-panel,.vy-tabs:focus-within")) {
        anchor = y;
      } else {
        anchor = condensed ? Math.max(anchor, y) : Math.min(anchor, y);
        if (y < 32 || (condensed ? anchor - y > 30 : y > 96 && y - anchor > 64)) {
          frame.toggleAttribute("data-condensed", y >= 32 && !condensed);
          anchor = y;
        }
      }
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
      return () => {
        requestAnimationFrame(() => {
          document.querySelector<HTMLButtonElement>(".mc-frame:not([inert]) .mini-credit .vy-info")?.focus({preventScroll:true});
        });
      };
    }
  }, [full]);

  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
    >
      <LazyMotion features={loadAnimations}>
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
          <div className="mc-frame" style={{ "--queue-width": queueWidth + "px", "--crystal-hue-a":libraryPalette?.[0], "--crystal-hue-b":libraryPalette?.[1] } as React.CSSProperties} inert={full}>
            <Ambient scope="library" src={track ? trackArtwork(track) : null} spatial={desktopSalon} active={!full}/>
            <div id="artist-plane" aria-hidden="true" />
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
                    <Suspense fallback={<LoadingMusic />}><Catalog path={path} /></Suspense>
                </Route>
              </AnimatePresence>
            </main>
            {sheet && <div className="panel-dim" aria-hidden="true" onClick={() => setPanel(null)} />}
            <AnimatePresence mode="popLayout">
              {panel && !full && (
                <motion.aside
                  key={panel}
                  role={sheet ? "dialog" : undefined} aria-modal={sheet || undefined}
                  aria-label={panel === "lyrics" ? "Lyrics" : "Up next"}
                  className="vy-panel vy-pane" data-panel={panel}
                  onScrollCapture={event => {
                    if (panel === "up-next" && event.target instanceof HTMLElement && event.target.matches(".vy-list"))
                      queueScroll.current = event.target.scrollTop;
                  }}
                  initial={reduced?false:phone?{y:"110%"}:{opacity:0}}
                  animate={phone?{y:0}:{opacity:1}}
                  exit={phone?{y:"110%",pointerEvents:"none"}:{opacity:0,pointerEvents:"none"}}
                  transition={{duration:reduced?0:phone?.25:.16}}
                >
                  {panel === "up-next" && !phone && (
                    <div role="separator" tabIndex={0} aria-label="Resize Up next"
                      aria-orientation="vertical" aria-valuemin={300} aria-valuemax={360}
                      aria-valuenow={queueWidth} className="queue-resize"
                      onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
                      onPointerMove={e => {
                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                          const right = e.currentTarget.parentElement!.getBoundingClientRect().right;
                          setQueueWidth(Math.max(300, Math.min(360, Math.round(right - e.clientX))));
                        }
                      }}
                      onKeyDown={e => {
                        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                        e.preventDefault();
                        setQueueWidth(w => Math.max(300, Math.min(360, w + (e.key === "ArrowLeft" ? 8 : -8))));
                      }}
                    />
                  )}
                  <header>
                    <h2>{panel === "lyrics" ? "Lyrics" : "Up next"}</h2>
                    {panel === "up-next" && !!p.queue.length && <button className="clear-queue" onClick={() => { if (confirm("Clear the queue?")) p.clearQueue(); }}>Clear</button>}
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
                    p.queue.length ? <Suspense fallback={<LoadingMusic />}><Tracks tracks={p.queue} queue initialScroll={queueScroll.current} /></Suspense>
                      : <p className="vy-empty">Your queue is empty.</p>
                  )}
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
          {createPortal(
            <AnimatePresence key={stageCycle}>
              {full && (
                <motion.div
                  className="stage-layer"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Now Playing"
                  key="stage"
                  initial={false}
                  animate={{ opacity: 1, pointerEvents: "auto" }}
                  exit={{ opacity: 0, pointerEvents: "none" }}
                  transition={{duration: reduced ? .08 : .36}}
                  onAnimationComplete={() => {
                    // An interrupted child layout animation can retain a finished exit.
                    if (!stageOpen.current) setStageCycle(cycle => cycle + 1);
                  }}
                >
                  <motion.div
                    className="stage-scrim"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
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
      </LazyMotion>
    </MotionConfig>
  );
}
