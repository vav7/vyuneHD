import { createContext, useContext, useLayoutEffect, useEffect, useRef, useState } from "react";
import { useArtworkColor } from "@/lib/artworkColor";
import { artworkSources } from "@/lib/artwork";

export const BackgroundContext = createContext<(src?: string | null) => void>(() => {});

export function PageArtwork({ src }: { src?: string | null }) {
  const set = useContext(BackgroundContext);
  useLayoutEffect(() => { if (src) set(src); }, [set, src]);
  return null;
}

function CoverWash({ src, fading, onReady }: { src: string; fading: boolean; onReady: (src: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext("2d");
    if (!node || !ctx) return;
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
      ctx.filter = "blur(39px) saturate(185%)";
      ctx.drawImage(image, (512 - w) / 2, (512 - h) / 2, w, h);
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
    if (!ready) return;
    const timer = setTimeout(() => setPrevious(ready), 720);
    return () => clearTimeout(timer);
  }, [ready]);
  const palette = useArtworkColor(ready || src);
  const [a, b, c] = palette?.palette || [];
  return (
    <div
      className="ambient"
      aria-hidden="true"
      style={{ backgroundColor: palette?.background || "#20090c" }}
    >
      <div
        className="ambient-field"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 18% 90%, " +
            (a || "#95132c") +
            ", transparent 70%), radial-gradient(ellipse at 72% 15%, " +
            (b || "#cc451d") +
            ", transparent 67%),linear-gradient(130deg," +
            (c || "#42100e") +
            ",#100605)",
        }}
      >
        {src && Array.from(new Set([previous, ready, src])).map(url =>
          url && <CoverWash key={url} src={url} fading={url !== ready && url !== src} onReady={setReady} />
        )}
      </div>
    </div>
  );
}
