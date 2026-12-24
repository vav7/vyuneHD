import { createContext, useContext, useLayoutEffect, useEffect, useRef, useState } from "react";
import { useArtworkColor } from "@/lib/artworkColor";
import { artworkSources } from "@/lib/artwork";

export const BackgroundContext = createContext<(src?: string | null) => void>(() => {});

export function PageArtwork({ src }: { src?: string | null }) {
  const set = useContext(BackgroundContext);
  useLayoutEffect(() => { if (src) set(src); }, [set, src]);
  return null;
}

// Keep one rendered wash for reopening the same track. A weak reference
// lets the browser reclaim its canvas as soon as memory is needed.
let recent: {src:string; surface:WeakRef<HTMLCanvasElement>} | undefined;
function CoverWash({ src, fading, onReady }: { src: string; fading: boolean; onReady: (src: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext("2d");
    if (!node || !ctx) return;
    const cached = recent?.src === src ? recent.surface.deref() : undefined;
    if (cached && cached !== node) {
      ctx.drawImage(cached, 0, 0);
      node.dataset.ready = "true";
      onReady(src);
      return;
    }
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    const sources = artworkSources(src, 256);
    const load = () => {
      const url = sources.shift();
      if (url) image.src = url;
    };
    image.onerror = load;
    image.onload = () => {
      const scale = 840 / Math.min(image.naturalWidth, image.naturalHeight);
      const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
      ctx.imageSmoothingQuality = "high";
      ctx.filter = "blur(48px) saturate(122%)";
      ctx.drawImage(image, (512 - w) / 2, (512 - h) / 2, w, h);
      if (typeof WeakRef !== "undefined") recent = {src, surface:new WeakRef(node)};
      node.dataset.ready = "true";
      onReady(src);
    };
    load();
    return () => { image.onload = image.onerror = null; };
  }, [src, onReady]);
  return <canvas width={512} height={512} ref={canvas} style={fading ? {opacity:0} : undefined} />;
}

export function Ambient({ src }: { src?: string | null }) {
  const [ready, setReady] = useState<string>();
  const [previous, setPrevious] = useState<string>();
  useEffect(() => {
    if (!ready || ready !== src) return;
    const timer = setTimeout(() => setPrevious(ready), 620);
    return () => clearTimeout(timer);
  }, [ready, src]);
  const palette = useArtworkColor(ready || src);
  const [a, b, c] = palette?.palette || [];
  return (
    <div
      className="ambient"
      aria-hidden="true"
      style={{ backgroundColor: palette?.background || "#29292e" }}
    >
      <div
        className="ambient-field"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 18% 90%, " +
            (a || "transparent") +
            ", transparent 70%), radial-gradient(ellipse at 72% 15%, " +
            (b || "transparent") +
            ", transparent 67%),linear-gradient(130deg," +
            (c || "transparent") +
            "," + (palette?.background || "#29292e") + ")",
        }}
      >
        {src && Array.from(new Set([ready === src ? previous : ready, src])).map(url =>
          url && <CoverWash key={url} src={url} fading={url !== ready && url !== src} onReady={setReady} />
        )}
      </div>
    </div>
  );
}
