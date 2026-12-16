import { fitCinema } from "./cinema";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { api, videoStreamUrl } from "@/lib/api";
import { attachHlsClip, type ClipHandle } from "@/lib/hlsClip";
import type { Track } from "@/lib/types";
import { currentTier } from "@/lib/perf";
import { audio, playerStore } from "@/store/player";
import { Art } from "./Music";

export default function MotionCover({
  track,
  film,
  videoId,
  watching,
  onFailure,
}: {
  track: Track;
  videoId?: string | null;
  watching: boolean;
  onFailure: () => void;
  film: HTMLDivElement | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [background, setMode] = useState<"art" | "motion" | "video">("motion");
  const reduced = useReducedMotion();
  const enabled = !reduced && currentTier() !== "low";
  const { data } = useQuery({
    queryKey: [
      "apple-motion-v2",
      track.id,
      track.title,
      track.artists.join("|"),
      track.album,
    ],
    queryFn: ({ signal }) => api.appleMotion(track, signal),
    enabled,
    staleTime: 86400000,
  });
  const [retry, setRetry] = useState<string | null>(null);
  const musicVideo = videoId
    ? videoStreamUrl(videoId) + (retry === videoId ? "?refresh=1" : "")
    : data?.mv?.url;
  // Limit speculative work to the 256 KiB opening range on desktop.
  useEffect(() => {
    if (!videoId || !enabled || watching || background === "video") return;
    const connection = (
      navigator as Navigator & {
        connection?: {
          saveData?: boolean;
          effectiveType?: string;
          type?: string;
        };
      }
    ).connection;
    if (
      connection?.saveData ||
      connection?.type === "cellular" ||
      (connection?.effectiveType && connection.effectiveType !== "4g") ||
      !matchMedia("(pointer: fine) and (min-width: 1024px)").matches ||
      matchMedia("(prefers-reduced-data: reduce)").matches
    )
      return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (document.hidden || audio.paused) return;
      void fetch(videoStreamUrl(videoId), {
        headers: { Range: "bytes=0-262143" },
        signal: controller.signal,
      })
        .then(async (res) => {
          if (res.status === 206) await res.arrayBuffer();
          else await res.body?.cancel();
        })
        .catch(() => {});
    }, 700);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [videoId, enabled, watching, background]);
  const mode = watching ? "video" : background;
  const src = watching
    ? musicVideo
    : enabled &&
      (mode === "motion" ? data?.url : mode === "video" ? musicVideo : null);
  useEffect(() => {
    const el = video.current;
    if (!el || !src || !film) return;
    const fail = () => {
      if (watching) onFailure();
      else setMode("art");
    };
    const stopFit = mode === "video" ? fitCinema(el) : undefined;
    let live = true;
    let clip: ClipHandle | null = null;
    const sync = () => {
      if (mode !== "video" || !videoId || !el.readyState) return;
      const position =
        Number.isFinite(el.duration) && el.duration > 0
          ? audio.currentTime % el.duration
          : audio.currentTime;
      if (Math.abs(el.currentTime - position) > 0.12) el.currentTime = position;
    };
    const pause = () => el.pause();
    const resume = () => {
      sync();
      void el.play().catch(() => {});
    };
    el.addEventListener("loadedmetadata", sync);
    // Avoid a seek → playing → seek loop when the video takes longer than
    // the sync tolerance to decode a keyframe.
    let lastCorrection = 0;
    const correctDrift = () => {
      if (
        el.seeking ||
        el.paused ||
        audio.paused ||
        performance.now() - lastCorrection < 4000
      )
        return;
      if (Math.abs(el.currentTime - audio.currentTime) < 0.3) return;
      lastCorrection = performance.now();
      sync();
    };
    el.addEventListener("timeupdate", correctDrift);
    audio.addEventListener("waiting", pause);
    audio.addEventListener("playing", resume);
    audio.addEventListener("seeked", sync);
    void attachHlsClip(el, src)
      .then((handle) => {
        if (!live) {
          handle?.destroy();
          return;
        }
        clip = handle;
        if (!handle) fail();
        else if (playerStore.playing) void el.play().catch(() => {});
      })
      .catch(() => {
        if (live) fail();
      });
    const timeout = watching
      ? window.setTimeout(() => {
          if (live && el.readyState < 2) fail();
        }, 15000)
      : undefined;
    return () => {
      clearTimeout(timeout);
      stopFit?.();
      live = false;
      clip?.destroy();
      el.removeEventListener("loadedmetadata", sync);
      el.removeEventListener("timeupdate", correctDrift);
      audio.removeEventListener("waiting", pause);
      audio.removeEventListener("playing", resume);
      audio.removeEventListener("seeked", sync);
    };
  }, [src, mode, videoId, film, watching, onFailure]);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (playerStore.playing) void el.play().catch(() => {});
    else el.pause();
  }, [src, playerStore.playing, film]);
  return (
    <>
      <Art item={track} size={900} />
      {src &&
        film &&
        createPortal(
          <video
            key={src}
            onLoadedData={(e) => (e.currentTarget.dataset.ready = "true")}
            onPlaying={(e) => (e.currentTarget.dataset.ready = "true")}
            ref={video}
            muted
            playsInline
            loop
            onError={() => {
              if (mode === "video" && videoId && retry !== videoId)
                setRetry(videoId);
              else if (watching) onFailure();
              else setMode("art");
            }}
          />,
          film,
        )}
      {enabled && (data?.url || musicVideo) && (
        <div className="vy-modes">
          <button aria-pressed={mode === "art"} onClick={() => setMode("art")}>
            Cover
          </button>
          {data?.url && (
            <button
              aria-pressed={mode === "motion"}
              onClick={() => setMode("motion")}
            >
              Motion
            </button>
          )}
          {musicVideo && (
            <button
              aria-pressed={mode === "video"}
              onClick={() => setMode("video")}
            >
              Video
            </button>
          )}
        </div>
      )}
    </>
  );
}
