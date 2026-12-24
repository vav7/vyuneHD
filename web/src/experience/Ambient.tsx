import { useArtworkColor } from "@/lib/artworkColor";
import { useEffect, useState } from "react";

export function Ambient({src}: {src?: string | null}) {
  const sample = useArtworkColor(src);
  const [a="#414141",b=a,c=b,d=a] = sample?.palette ?? [];
  const field = [
    "radial-gradient(ellipse at 18% 16%,"+a+",transparent 64%)",
    "radial-gradient(ellipse at 94% 28%,"+b+",transparent 62%)",
    "radial-gradient(ellipse at 40% 105%,"+c+",transparent 68%)",
    "color-mix(in oklab,"+d+",black 42%)"
  ].join(",");
  const [layers, setLayers] = useState([field]);
  useEffect(() => {
    if (!sample && src) return;
    setLayers(old => old.at(-1) === field ? old : [old[old.length-1],field]);
  },[field,sample,src]);
  return <div className="ambient" aria-hidden>
    {layers.map(background => <div className="ambient-field" key={background} style={{background}} />)}
  </div>;
}
