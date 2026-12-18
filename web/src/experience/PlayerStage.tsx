import { liveTrack } from "@/lib/types";
import { useQuery } from "@tanstack/react-query";
import { api, mvQueryKey } from "@/lib/api";
import { change, useOptions } from "@/store/preferences";
import { useCallback, useLayoutEffect } from "react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronDown, Maximize, Minimize } from "@/components/icons/SfIcons";
import { playerStore as p, trackArtwork } from "@/store/player";
import type { Track } from "@/lib/types";
import { Ambient } from "./Ambient";
import { Art, Tracks } from "./Music";
import { Transport, playerSpring } from "./Transport";
import { Lyrics, LyricStrip } from "./Lyrics";
import { usePanel } from "./panel";
const MotionCover = lazy(() => import("./MotionCover"));

// Keep the audio clock independent of the controls' visibility.
function useStageVisibility(isLyrics: boolean) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    let timer = 0,
      dragging = false,
      keyboard = false;
    const chrome = "header,.stage-controls,.expand-mv,.lyric-source,.film-status,[role=status]";
    const setIdle = (idle: boolean) => {
      if (isLyrics) {
        if (idle && document.activeElement?.closest(chrome)) el.focus({preventScroll:true});
        el.querySelectorAll<HTMLElement>(chrome).forEach(node => node.inert = idle);
      }
      el.dataset.idle = String(idle);
    };
    const hide = () => {
      if (
        dragging ||
        keyboard ||
        (isLyrics
          ? el.querySelector("[aria-expanded=true]:not([aria-label=Volume]),[role=menu]") || document.querySelector(".provider-sheet,[role=menu]")
          : el.querySelector("[aria-expanded=true],[role=menu]"))
      ) {
        timer = window.setTimeout(hide, 500);
        return;
      }
      setIdle(true);
    };
    const wake = () => {
      window.clearTimeout(timer);
      if (el.dataset.idle !== "false") setIdle(false);
      timer = window.setTimeout(hide, 3500);
    };
    // Touch browsers can hit-test again for the synthetic click after
    // the controls become visible. Consume just that wake gesture.
    let wakeTap = false;
    const blockWakeClick = (event: MouseEvent) => {
      if (!wakeTap || !event.detail) return;
      wakeTap = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const down = () => {
      wakeTap = isLyrics && el.dataset.idle === "true";
      keyboard = false;
      dragging = true;
      wake();
    };
    const release = () => {
      dragging = false;
      wake();
    };
    const move = () => {
      keyboard = false;
      wake();
    };
    const key = (event: KeyboardEvent) => {
      keyboard = event.key === "Tab" && el.dataset.view !== "lyrics";
      wake();

      if (
        event.code === "Space" &&
        !event.repeat &&
        (event.target === el || event.target === el.parentElement)
      ) {
        event.preventDefault();
        p.toggle();
      }
    };
    const reset = () => { keyboard = false; release(); };
    const menus = new MutationObserver(() => {
      if (isLyrics && !el.querySelector("[aria-expanded=true]")) wake();
    });
    if (isLyrics) menus.observe(el, {subtree:true, attributes:true, attributeFilter:["aria-expanded"]});
    window.addEventListener("blur", reset);
    el.addEventListener("pointermove", move);
    el.addEventListener("touchstart", move, { passive: true });
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("click", blockWakeClick, true);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    document.addEventListener("fullscreenchange", wake);
    window.addEventListener("keydown", key);
    wake();
    return () => {
      menus.disconnect();
      setIdle(false);
      window.removeEventListener("blur", reset);
      clearTimeout(timer);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("touchstart", move);
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("click", blockWakeClick, true);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);

      document.removeEventListener("fullscreenchange", wake);
      window.removeEventListener("keydown", key);
    };
  }, [isLyrics]);
  return root;
}

function ScreenToggle() {
  const [expanded, setExpanded] = useState(false);
  const owned = useRef(false);
  useEffect(() => {
    const update = () => {
      setExpanded(!!document.fullscreenElement);
      if (!document.fullscreenElement) owned.current = false;
    };
    update();
    document.addEventListener("fullscreenchange", update);
    return () => {
      document.removeEventListener("fullscreenchange", update);
      if (owned.current && document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
    };
  }, []);
  if (!document.fullscreenEnabled) return null;
  return (
    <button
      aria-label={
        expanded ? "Exit browser fullscreen" : "Enter browser fullscreen"
      }
      onClick={async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else {
            await document.documentElement.requestFullscreen();
            owned.current = true;
          }
        } catch {
          setExpanded(!!document.fullscreenElement);
        }
      }}
    >
      {expanded ? <Minimize /> : <Maximize />}
    </button>
  );
}
export default function PlayerStage({ track }: { track: Track }) {
  const { view, lyrics, sidePanel: panel } = usePanel();
  const mv = useQuery({
    queryKey: mvQueryKey(track),
    queryFn: ({ signal }) => api.resolveMv(track, signal),
    enabled: !track.mvVideoId && !track.officialVideoId && !liveTrack(track),

    staleTime: (query) => (query.state.data?.videoId ? 6 * 3600_000 : 300_000),
  });
  const { mv: watch } = useOptions();
  const [failed, setFailed] = useState(false);
  const videoId =
    track.mvVideoId || track.officialVideoId ||
    (liveTrack(track)
      ? track.source === "yt"
        ? track.id
        : undefined
      : mv.data?.videoId);
  const direct = liveTrack(track);
  const watching = direct || watch === track.id;
  const [expanded, setExpanded] = useState(false);
  const [ready, setReady] = useState(false);
  const cinema = ready && watching && expanded && !lyrics && !panel;
  useEffect(() => {
    if (!cinema) return;
    const collapse = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        document.querySelector(".more-sheet,.inline-volume")
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      setExpanded(false);
    };
    window.addEventListener("keydown", collapse, true);
    return () => window.removeEventListener("keydown", collapse, true);
  }, [cinema]);
  function selectMode(mode: string) {
    setExpanded(false);
    change({ mv: mode === "MV" ? track.id : null });
    view(mode === "Lyrics", mode !== "MV");
  }
  const fail = useCallback(() => {
    change({ mv: null });
    setFailed(true);
  }, []);
  useLayoutEffect(() => {
    setReady(false);
    setExpanded(direct);
    if (direct) {
      change({ mv: track.id });
      view(false, false);
    }
    setFailed(false);
  }, [track.id, direct]);
  useEffect(() => {
    if (watching && !videoId && !mv.isFetching) fail();
  }, [watching, videoId, mv.isFetching, fail]);
  useEffect(() => {
    if (failed) {
      const t = setTimeout(() => setFailed(false), 3500);
      return () => clearTimeout(t);
    }
  }, [failed]);
  const root = useStageVisibility(lyrics && panel !== "up-next");
  const [film, setFilm] = useState<HTMLDivElement | null>(null);
  return (
    <motion.div
      ref={root}
      tabIndex={-1}
      data-cinema={cinema}
      data-full-screen
      className="vy-full"
      data-view={
        watching && !lyrics && !panel
          ? "mv"
          : panel === "up-next"
            ? "queue"
            : lyrics
              ? "lyrics"
              : "art"
      }
    >
      <motion.div
        className="stage-backdrop"
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      >
        <Ambient src={trackArtwork(track)} />
        <div aria-hidden="true" className="stage-film" ref={setFilm} />
      </motion.div>
      {((watching && !videoId) || failed) && (
        <div className="film-status" role="status">
          {failed ? "Video unavailable" : "Loading video…"}
        </div>
      )}
      <header>
        <button
          aria-label="Minimize player"
          onClick={() => p.setFullscreen(false)}
        >
          <ChevronDown />
        </button>
        {!direct && <div className="view-toggle" role="group" aria-label="Player mode">
          {["Art", "Lyrics", "MV"].map((mode) => {
            const active =
              !panel && mode === (lyrics ? "Lyrics" : watching ? "MV" : "Art");
            return (
              <button
                key={mode}
                aria-pressed={active}
                onClick={() => selectMode(mode)}
              >
                {active && <motion.span layoutId="stage-mode" />}
                {mode}
              </button>
            );
          })}
        </div>}
        <div className="stage-tools">
          <ScreenToggle />
        </div>
      </header>
      <motion.div
        className="vy-album"
        data-mv={watching}
        data-mv-ready={watching && ready}
      >
        <motion.div layoutId="vy-active-art" transition={playerSpring} style={{ borderRadius: cinema ? 0 : 12 }} className="vy-poster">
          <Suspense fallback={<Art item={track} size={900} />}>
            <MotionCover
              watching={watching}
              videoId={videoId}
              onReady={setReady}
              film={film}
              key={track.id}
              track={track}
            />
          </Suspense>
          {watching && (
            <button
              className="expand-mv"
              aria-label={cinema ? "Collapse video" : "Expand video"}
              onClick={() => {
                if (!cinema) view(false, false);
                setExpanded(!cinema);
              }}
            />
          )}
        </motion.div>
        {!lyrics && !watching && !panel && (
          <LyricStrip key={track.id} track={track} />
        )}
        <Transport stage />
      </motion.div>
      {panel === "up-next" ? (
        <Tracks tracks={p.queue} queue />
      ) : (
        lyrics && <Lyrics key={track.id} track={track} />
      )}
    </motion.div>
  );
}
