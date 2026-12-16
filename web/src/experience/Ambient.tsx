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
      const scale = 512 / Math.min(image.naturalWidth, image.naturalHeight);
      const w = image.naturalWidth * scale,
        h = image.naturalHeight * scale;
      const buffer = document.createElement("canvas");
      buffer.width = buffer.height = 512;
      const layer = buffer.getContext("2d");
      if (!layer) return;
      layer.drawImage(image, (512 - w) / 2, (512 - h) / 2, w, h);
      // A multi-resolution pass gives Safari the same soft falloff without canvas filters.
      for (const edge of [128, 32, 12, 32, 128, 256]) {
        const temp = document.createElement("canvas");
        temp.width = temp.height = edge;
        const surface = temp.getContext("2d");
        if (!surface) return;
        surface.imageSmoothingQuality = "high";
        surface.drawImage(buffer, 0, 0, edge, edge);
        buffer.width = buffer.height = edge;
        layer.drawImage(temp, 0, 0);
      }
      ctx.imageSmoothingQuality = "high";
      ctx.filter = "blur(36px) saturate(195%) contrast(108%)";
      ctx.drawImage(buffer, -130, -130, 772, 772);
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
  return <canvas width={512} height={512} ref={canvas} />;
}
export function Ambient({ src }: { src?: string | null }) {
  const palette = useArtworkColor(src);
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
        {src && <CoverWash key={src} src={src} />}
      </div>
    </div>
  );
}
