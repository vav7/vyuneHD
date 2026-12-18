import { useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";
import { attachHlsClip, type ClipHandle } from "@/lib/hlsClip";

import { usePlayer } from "@/store/player";

export function ArtistPlane({src, poster, onError}: {
  src: string; poster?: string; onError: () => void;
}) {
  return <>
    {poster && <img src={poster} alt="" fetchPriority="high" onError={onError} />}
    {src && <BannerFilm key={src} src={src} />}
  </>;
}

function BannerFilm({
  src,
}: {
  src: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const inactive = usePlayer().fullscreen || reduced;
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
      onPlaying={(e) => (e.currentTarget.dataset.ready = "true")}
      onError={(e) => delete e.currentTarget.dataset.ready}
    />
  );
}
