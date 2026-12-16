import { useEffect, useRef } from "react";
import { useArtworkColor } from "@/lib/artworkColor";
import { artworkSources } from "@/lib/artwork";

// Bake a small, overscanned wash once. No active filters in the scroll path.
function CoverWash({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const ctx = node.getContext("2d");
    if (!ctx) return;
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      const tiny = document.createElement("canvas");
      tiny.width = 12;
      tiny.height = 8;
      const layer = tiny.getContext("2d");
      if (!layer) return;
      layer.drawImage(image, 0, 0, 12, 8);
      ctx.imageSmoothingQuality = "high";
      ctx.filter = "blur(7px)";
      ctx.drawImage(tiny, -16, -12, 128, 88);
      ctx.filter = "none";
      ctx.fillStyle = "#ffffff04";
      for (let i = 0; i < 1450; i++)
        ctx.fillRect(Math.random() * 96, Math.random() * 64, 1, 1);
      node.dataset.ready = "true";
    };
    const sources = artworkSources(src, 100);
    image.referrerPolicy = "no-referrer";
    const load = () => {
      const url = sources.shift();
      if (url) image.src = url;
    };
    image.onerror = load;
    load();
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [src]);
  return <canvas width={96} height={64} ref={canvas} />;
}
export function Ambient({ src }: { src?: string | null }) {
  const palette = useArtworkColor(src);
  const [a, b, c] = palette?.palette || [];
  return (
    <div
      className="ambient"
      aria-hidden="true"
      style={{ backgroundColor: palette?.background || "#101014" }}
    >
      <div
        className="ambient-field"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 18% 90%, " +
            (a || "#28282b") +
            ", transparent 70%), radial-gradient(ellipse at 72% 15%, " +
            (b || "#37373a") +
            ", transparent 67%),linear-gradient(130deg," +
            (c || "#252528") +
            ",#09090d)",
        }}
      >
        {src && <CoverWash key={src} src={src} />}
      </div>
    </div>
  );
}
