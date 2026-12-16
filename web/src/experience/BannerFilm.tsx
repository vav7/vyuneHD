import { useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";
import { attachHlsClip, type ClipHandle } from "@/lib/hlsClip";
import { currentTier } from "@/lib/perf";
import { playerStore } from "@/store/player";

export function BannerFilm({
  src,
  onFrame,
}: {
  src: string;
  onFrame: (frame: HTMLVideoElement) => void;
}) {
  const previous = useRef(0);
  const ref = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const inactive = playerStore.fullscreen || reduced || currentTier() === "low";
  useEffect(() => {
    const el = ref.current;
    if (!el || inactive) return;
    let live = true,
      visible = false,
      started = false;
    let clip: ClipHandle | null = null;
    function update() {
      if (!el || !live) return;
      if (document.hidden || !visible) {
        el.pause();
        return;
      }
      if (!started) {
        started = true;
        void attachHlsClip(el, src, { maxBufferLength: 4 })
          .then((handle) => {
            if (!live) {
              handle?.destroy();
              return;
            }
            clip = handle;
            if (clip) update();
          })
          .catch(() => {});
      }
      if (clip) void el.play().catch(() => {});
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(el);
    document.addEventListener("visibilitychange", update);
    return () => {
      live = false;
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      el.pause();
      clip?.destroy();
    };
  }, [src, inactive]);
  return inactive ? null : (
    <video
      key={src}
      ref={ref}
      muted
      loop
      playsInline
      aria-hidden="true"
      onTimeUpdate={({ currentTarget: el }) => {
        const now = performance.now();
        if (!el.paused && el.readyState >= 2 && now - previous.current >= 750) {
          previous.current = now;
          onFrame(el);
        }
      }}
      onPlaying={(e) => (e.currentTarget.dataset.ready = "true")}
      onError={(e) => delete e.currentTarget.dataset.ready}
    />
  );
}
