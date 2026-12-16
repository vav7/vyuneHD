import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { change, useOptions } from "./Options";
import { useCallback } from "react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronDown, Maximize, Minimize } from "lucide-react";
import { playerStore as p, thumbCandidates } from "@/store/player";
import type { Track } from "@/lib/types";
import { Ambient } from "./Ambient";
import { Art, Tracks } from "./Music";
import { Transport } from "./Transport";
import { Lyrics } from "./Lyrics";
import { usePanel } from "./panel";
const MotionCover = lazy(() => import("./MotionCover"));

// Keep the audio clock independent of the controls' visibility.
function useStageVisibility() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let timer = 0,
      dragging = false,
      keyboard = false;
    const hide = () => {
      if (
        dragging ||
        keyboard ||
        el.querySelector("[aria-expanded=true],[role=menu]")
      ) {
        timer = window.setTimeout(hide, 500);
        return;
      }
      el.dataset.idle = "true";
    };
    const wake = () => {
      window.clearTimeout(timer);
      el.dataset.idle = "false";
      timer = window.setTimeout(hide, 2400);
    };
    const down = () => {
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
      keyboard = event.key === "Tab";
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
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    document.addEventListener("fullscreenchange", wake);
    window.addEventListener("keydown", key);
    wake();
    return () => {
      clearTimeout(timer);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);

      document.removeEventListener("fullscreenchange", wake);
      window.removeEventListener("keydown", key);
    };
  }, []);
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
  const { lyrics, sidePanel: panel } = usePanel();
  const mv = useQuery({
    queryKey: ["mv-resolve-v9", track.id, track.title, track.artists.join("|")],
    queryFn: ({ signal }) => api.resolveMv(track, signal),
    enabled: !track.mvVideoId,

    staleTime: (query) => (query.state.data?.videoId ? 6 * 3600_000 : 30_000),
  });
  const { mv: watch } = useOptions();
  const [failed, setFailed] = useState(false);
  const videoId = track.mvVideoId || mv.data?.videoId;
  const watching = watch === track.id;
  const fail = useCallback(() => {
    change({ mv: null });
    setFailed(true);
  }, []);
  useEffect(() => {
    if (track.isVideo && track.mvVideoId) change({ mv: track.id });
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
  const root = useStageVisibility();
  const [film, setFilm] = useState<HTMLDivElement | null>(null);
  return (
    <motion.div
      ref={root}
      tabIndex={-1}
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
      initial={{ opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
    >
      <Ambient src={thumbCandidates(track)[0]} />
      <div aria-hidden="true" className="stage-film" ref={setFilm} />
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
        <div className="stage-tools">
          <ScreenToggle />
        </div>
      </header>
      <div className="vy-album" data-mv={watching}>
        <motion.div layout="position" className="vy-poster">
          <Suspense fallback={<Art item={track} size={900} />}>
            <MotionCover
              watching={watching}
              videoId={videoId}
              onFailure={fail}
              film={film}
              key={track.id}
              track={track}
            />
          </Suspense>
        </motion.div>
        <Transport />
      </div>
      {panel === "up-next" ? (
        <Tracks tracks={p.queue} queue />
      ) : (
        lyrics && <Lyrics key={track.id} track={track} />
      )}
    </motion.div>
  );
}
