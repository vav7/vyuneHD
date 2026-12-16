import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useCallback } from "react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronDown, Maximize, Minimize } from "lucide-react";
import { playerStore as p, thumbCandidates } from "@/store/player";
import type { Track } from "@/lib/types";
import { Ambient } from "./Ambient";
import { Art, Tracks, TrackMenu } from "./Music";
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
    // A newly resolved view must stay reachable even on a slow connection.
    const views = new MutationObserver(wake);
    const toggle = el.querySelector(".view-toggle");
    if (toggle) views.observe(toggle, { childList: true });
    document.addEventListener("fullscreenchange", wake);
    window.addEventListener("keydown", key);
    wake();
    return () => {
      clearTimeout(timer);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      views.disconnect();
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
export default function PlayerStage({
  track,
  view,
}: {
  track: Track;
  view: (enabled: boolean) => void;
}) {
  const { lyrics, sidePanel: panel } = usePanel();
  const mv = useQuery({
    queryKey: ["mv-resolve-v9", track.id, track.title, track.artists.join("|")],
    queryFn: ({ signal }) => api.resolveMv(track, signal),

    staleTime: (query) => (query.state.data?.videoId ? 6 * 3600_000 : 30_000),
  });
  const [watch, setWatch] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const watching =
    watch === track.id && !!mv.data?.videoId && !lyrics && panel !== "up-next";
  const fail = useCallback(() => {
    setWatch(null);
    setFailed(true);
  }, []);
  useEffect(() => {
    setWatch(null);
    setFailed(false);
  }, [track.id]);
  useEffect(() => {
    if (!failed) return;
    const timer = window.setTimeout(() => setFailed(false), 3500);
    return () => clearTimeout(timer);
  }, [failed]);
  function select(mode: "art" | "lyrics" | "mv") {
    setFailed(false);
    setWatch(mode === "mv" ? track.id : null);
    view(mode === "lyrics");
  }
  const root = useStageVisibility();
  const [film, setFilm] = useState<HTMLDivElement | null>(null);
  return (
    <motion.div
      ref={root}
      tabIndex={-1}
      data-full-screen
      className="vy-full"
      data-view={
        watching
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
      {(watching || failed) && (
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
        <div className="view-toggle" role="group" aria-label="Player view">
          <button
            aria-pressed={!watching && !lyrics && panel !== "up-next"}
            onClick={() => select("art")}
          >
            Art
          </button>
          <button
            aria-pressed={lyrics && panel !== "up-next"}
            onClick={() => select("lyrics")}
          >
            Lyrics
          </button>
          {mv.data?.videoId && (
            <button
              aria-label="Watch music video"
              aria-pressed={watching}
              onClick={() => select("mv")}
            >
              MV
            </button>
          )}
        </div>
        <div className="stage-tools">
          <ScreenToggle />
          <TrackMenu track={track} />
        </div>
      </header>
      <div className="vy-album">
        <motion.div layout="position" className="vy-poster">
          <Suspense fallback={<Art item={track} size={900} />}>
            <MotionCover
              watching={watching}
              videoId={mv.data?.videoId}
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
