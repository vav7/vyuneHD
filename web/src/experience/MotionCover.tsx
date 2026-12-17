import { useOptions } from "@/store/preferences";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { api, videoStreamUrl } from "@/lib/api";
import { attachHlsClip, type ClipHandle } from "@/lib/hlsClip";
import type { Track } from "@/lib/types";
import { audio, playerStore, usePlayer } from "@/store/player";
import { cinemaScale } from "@/lib/cinemaScale";
import { Art } from "./Music";

export default function MotionCover({
  track,
  film,
  videoId,
  watching,
  onReady,
}: {
  track: Track;
  videoId?: string | null;
  watching: boolean;
  onReady: (ready: boolean) => void;
  film: HTMLDivElement | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [still, setStill] = useState(false);
  const reduced = useReducedMotion();
  const enabled =
    useOptions().liveArtwork &&
    !watching &&
    !reduced;
  const { data } = useQuery({
    queryKey: [
      "apple-motion-v3",
      track.id,
      track.title,
      track.artists.join("|"),
      track.album,
    ],
    queryFn: ({ signal }) => api.appleMotion(track, signal),
    enabled,
    staleTime: 86400000,
  });
  const freeze = useRef<HTMLCanvasElement>(null);
  const ambient = useRef<HTMLCanvasElement>(null);
  const hasFrame = useRef(false);
  const [retry, setRetry] = useState(0);
  const musicVideo = videoId
    ? videoStreamUrl(videoId) +
      (retry ? "?refresh=1&attempt=" + retry : "")
    : undefined;
  useEffect(() => {
    if (
      !videoId ||
      track.mvVideoId ||
      watching ||
      (navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData ||
      matchMedia("(prefers-reduced-data: reduce)").matches
    )
      return;
    const controller = new AbortController();
    void fetch(videoStreamUrl(videoId), {
      headers: { Range: "bytes=0-262143" },
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 206) await res.arrayBuffer();
        else await res.body?.cancel();
      })
      .catch(() => {});

    return () => {
      controller.abort();
    };
  }, [videoId, watching, track.mvVideoId]);
  const mode = watching ? "video" : "motion";
  const { playing } = usePlayer();
  useEffect(() => setStill(false), [mode, data?.url]);
  const src = watching ? musicVideo : enabled && !still ? data?.url : null;
  useEffect(() => {
    onReady(false);
  }, [watching, videoId, track.id, onReady]);
  useEffect(() => {
    if (video.current) reveal(video.current);
  }, [src, watching, onReady, track.id]);
  useEffect(() => {
    if (!watching) {
      setRetry(0);
      return;
    }
    if (!film || !video.current) return;
    const poster = video.current.parentElement!;
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ambient.current = canvas;
    film.append(canvas);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = 0.28;
    let last = -1;
    let samples = 0, nextSample = 2;
    poster.style.setProperty("--mv-crop", "1");
    const timer = setInterval(() => {
      const el = video.current;
      if (!el || el.readyState < 2 || document.hidden || last === el.currentTime)
        return;
      last = el.currentTime;
      hasFrame.current = true;
      const sample = samples < 4 && last >= nextSample;
      ctx.globalAlpha = sample ? 1 : 0.28;
      ctx.drawImage(el, 0, 0, 160, 90);
      if (sample) {
        samples++;
        nextSample = last + 2;
        const scale = cinemaScale(ctx.getImageData(0, 0, 160, 90).data);
        if (scale > 1) {
          poster.style.setProperty("--mv-crop", String(scale));
          samples = 4;
        }
      }
    }, 1000 / 24);
    return () => {
      clearInterval(timer);
      canvas.remove();
      ambient.current = null;
      hasFrame.current = false;
      poster.style.removeProperty("--mv-crop");
    };
  }, [film, videoId, watching]);
  useEffect(() => {
    const el = video.current;
    if (!el || !src) return;
    let live = true;
    let retryTimer = 0;
    const fail = () => {
      if (!live || retryTimer) return;
      if (!watching) return setStill(true);
      const frame = freeze.current;
      const source = el.readyState >= 2 ? el : ambient.current;
      if (frame?.hidden && source && (el.readyState >= 2 || hasFrame.current)) {
        frame.width = Math.min(1920, el.videoWidth || 160);
        frame.height = Math.round(frame.width * (el.videoHeight / el.videoWidth || 9 / 16));
        frame.getContext("2d")?.drawImage(source, 0, 0, frame.width, frame.height);
        frame.hidden = false;
      }
      if (frame?.hidden) onReady(false);
      retryTimer = window.setTimeout(() => {
        if (live) setRetry(n => n + 1);
      }, Math.min(8000, 250 * 2 ** Math.min(5, retry)));
    };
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
    const snap = () => {
      if (!watching || !el.readyState) return;
      el.playbackRate = 1;
      el.currentTime = audio.currentTime;
    };
    const pause = () => el.pause();
    const resume = () => {
      sync();
      void el.play().catch(() => {});
    };
    el.addEventListener("loadedmetadata", snap);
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
    audio.addEventListener("seeked", snap);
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
      clearTimeout(retryTimer);
      retryTimer = 0;
      if (freeze.current) freeze.current.hidden = true;
    };
    const buffer = () => {
      if (!watching) return;
      clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        if (live && el.readyState < 3) fail();
      }, 12000);
    };
    buffer();
    el.addEventListener("waiting", buffer);
    el.addEventListener("stalled", buffer);
    el.addEventListener("canplay", ready);
    el.addEventListener("error", fail);
    return () => {
      clearTimeout(timeout);
      clearTimeout(retryTimer);
      el.removeEventListener("waiting", buffer);
      el.removeEventListener("stalled", buffer);
      el.removeEventListener("canplay", ready);
      el.removeEventListener("error", fail);

      live = false;
      clip?.destroy();
      el.removeEventListener("loadedmetadata", snap);
      el.removeEventListener("timeupdate", correctDrift);
      audio.removeEventListener("waiting", pause);
      audio.removeEventListener("playing", resume);
      audio.removeEventListener("seeked", snap);
    };
  }, [src, mode, videoId, watching, retry, onReady]);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (playing) void el.play().catch(() => {});
    else el.pause();
  }, [playing, src]);
  function reveal(el: HTMLVideoElement) {
    if (el.readyState < 2) return;
    if (watching) {
      if (el.seeking) return;
      if (freeze.current) freeze.current.hidden = true;
      onReady(true);
    } else el.dataset.artReady = "true";
  }
  return (
    <>
      <Art item={track} size={900} />
      {src && (
        <video
          key={mode + src}
          data-art-ready={watching ? undefined : "false"}
          onCanPlay={event => reveal(event.currentTarget)}
          onSeeked={event => reveal(event.currentTarget)}
          onPlaying={event => reveal(event.currentTarget)}
          onLoadedData={event => reveal(event.currentTarget)}
          ref={video}
          muted
          playsInline
          loop
          preload="auto"
        />
      )}
      {watching && <canvas className="mv-freeze" hidden aria-hidden ref={freeze} />}
    </>
  );
}
