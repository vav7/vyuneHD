

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { api, videoStreamUrl } from "@/lib/api";
import { attachHlsClip, type ClipHandle } from "@/lib/hlsClip";
import type { Track } from "@/lib/types";
import { currentTier } from "@/lib/perf";
import { audio, playerStore, usePlayer } from "@/store/player";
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
  const [still, setStill] = useState(false);
  const [waiting, setWaiting] = useState(false);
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
    if (!videoId || !enabled || watching) return;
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
  }, [videoId, enabled, watching]);
  const mode = watching ? "video" : "motion";
  const { playing } = usePlayer();
  useEffect(() => setStill(false), [mode, data?.url]);
  const src = watching ? musicVideo : enabled && !still ? data?.url : null;
  useEffect(() => {
    if (!watching) {
      setRetry(null);
      return;
    }
    const el = video.current;
    if (!el || !film || !src) return;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 36;
    const ctx = canvas.getContext("2d");
    film.append(canvas);
    const draw = () => {
      if (el.readyState >= 2 && !document.hidden)
        ctx?.drawImage(el, 0, 0, 64, 36);
    };
    const timer = setInterval(draw, 56);
    return () => {
      clearInterval(timer);
      canvas.remove();
    };
  }, [film, src, watching]);
  useEffect(() => {
    const el = video.current;
    if (!el || !src) return;
    const fail = () => {
      if (!watching) setStill(true);
      else if (videoId && retry !== videoId) setRetry(videoId);
      else onFailure();
    };

    let live = true;
    let clip: ClipHandle | null = null;
    const sync = () => {
      if (mode !== "video" || !videoId || !el.readyState) return;
      const position =
        Number.isFinite(el.duration) && el.duration > 0
          ? audio.currentTime % el.duration
          : audio.currentTime;
      const delta = position - el.currentTime;
      el.playbackRate =
        Math.abs(delta) > 0.12 && Math.abs(delta) <= 0.45
          ? delta > 0
            ? 1.03
            : 0.97
          : 1;
      if (Math.abs(delta) > 0.45) el.currentTime = position;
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
        performance.now() - lastCorrection < 450
      )
        return;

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
    let timeout = 0;
    const ready = () => {
      clearTimeout(timeout);
      setWaiting(false);
    };
    const buffer = () => {
      if (!watching) return;
      clearTimeout(timeout);
      setWaiting(true);
      timeout = window.setTimeout(() => {
        if (live && el.readyState < 2) fail();
      }, 12000);
    };
    buffer();
    el.addEventListener("waiting", buffer);
    el.addEventListener("canplay", ready);
    el.addEventListener("error", fail);
    return () => {
      clearTimeout(timeout);
      el.removeEventListener("waiting", buffer);
      el.removeEventListener("canplay", ready);
      el.removeEventListener("error", fail);

      live = false;
      clip?.destroy();
      el.removeEventListener("loadedmetadata", sync);
      el.removeEventListener("timeupdate", correctDrift);
      audio.removeEventListener("waiting", pause);
      audio.removeEventListener("playing", resume);
      audio.removeEventListener("seeked", sync);
    };
  }, [src, mode, videoId, watching, onFailure, retry]);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (playing) void el.play().catch(() => {});
    else el.pause();
  }, [playing, src]);
  return (
    <>
      <Art item={track} size={900} />
      {src && (
        <video
          key={src}
          ref={video}
          muted
          playsInline
          loop
          onLoadedData={(e) => (e.currentTarget.dataset.ready = "true")}
        />
      )}
      {watching && waiting && (
        <span role="status" className="vy-pane buffering">
          Buffering…
        </span>
      )}
    </>
  );
}
