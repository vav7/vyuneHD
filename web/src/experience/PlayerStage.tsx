import { playerSpring, selectionSpring } from "./motion";

import { useQuery } from "@tanstack/react-query";
import { api, mvQueryKey } from "@/lib/api";
import { change, useOptions } from "@/store/preferences";
import { useCallback, useLayoutEffect } from "react";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronDown, Maximize, Minimize } from "@/components/icons/SfIcons";
import { playerStore as p, trackArtwork } from "@/store/player";
import type { Track } from "@/lib/types";
import { Ambient } from "./Ambient";
import { Tracks } from "./Music";
import { Transport } from "./Transport";
import { Lyrics, LyricStrip } from "./Lyrics";
import { usePanel } from "./panel";
import MotionCover from "./MotionCover";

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
        document.activeElement?.closest(chrome) ||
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
    enabled: !track.isLive,
    retry: 1,

    staleTime: (query) => (query.state.data?.videoId ? 6 * 3600_000 : 300_000),
  });
  const { mv: watch } = useOptions();
  const [failed, setFailed] = useState(false);
  const videoId = mv.data?.videoId;
  const watching = watch === track.id;
  const [expanded, setExpanded] = useState(false);
  const ready = !!videoId;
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
    setExpanded(false);
    setFailed(false);
  }, [track.id]);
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

  return (
    <div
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
      <div className="stage-backdrop">
        <Ambient src={trackArtwork(track)} />

      </div>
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
        <div className="view-toggle" role="group" aria-label="Player mode">
          {["Art", "Lyrics", "MV"].map((mode) => {
            const active =
              !panel && mode === (lyrics ? "Lyrics" : watching ? "MV" : "Art");
            return (
              <button
                key={mode}
                aria-pressed={active}
                onClick={() => selectMode(mode)}
              >
                {active && <motion.span layoutId="stage-mode" transition={selectionSpring} />}
                {mode}
              </button>
            );
          })}
        </div>
        <div className="stage-tools">
          <ScreenToggle />
        </div>
      </header>
      <div
        className="vy-album"
        data-mv={watching}
        data-mv-ready={watching && ready}
      >
        <motion.div layoutId="vy-active-art" transition={playerSpring}
          style={{ borderRadius: cinema ? 0 : 12 }} className="vy-poster">
          {watching && videoId ? (
            <a className="official-reference" href={"https://www.youtube.com/watch?v="+videoId}
              target="_blank" rel="noopener noreferrer">
              <img src={mv.data?.thumbnail} alt="" />
              <span><strong>{mv.data?.title}</strong>{mv.data?.channel} · Open on YouTube ↗</span>
            </a>
          ) : <MotionCover key={track.id} track={track} />}
          {watching && videoId && (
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
      </div>
      {panel === "up-next" ? (
        <Tracks tracks={p.queue} queue />
      ) : (
        lyrics && <Lyrics key={track.id} track={track} />
      )}
    </div>
  );
}
