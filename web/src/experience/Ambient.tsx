import { useArtworkColor, meshPixels, polishedCrystalMesh } from "@/lib/artworkColor";
import { useEffect, useMemo, useState } from "react";

const neutral = ["oklch(.66 0 0)", "oklch(.42 0 0)", "oklch(.30 0 0)", "oklch(.17 0 0)"];
// Deliberately asymmetric light field, not four equal corner blobs. The high
// chroma key light washes the artwork side, with a quieter complementary pool
// beyond the controls. Source hues remain intact, including monochrome covers.
export function fieldOf(colors: string[]) {
  const [a,b,c,d] = colors.length === 4 ? colors : neutral;
  const deep = "color-mix(in oklab, " + d + ", #08090a 35%)";
  return [
    "radial-gradient(ellipse 59% 74% at 13% 21%, " + a + " 0%, " + a + " 8%, transparent 84%)",
    "radial-gradient(ellipse 69% 78% at 89% 15%, " + b + " 0%, transparent 80%)",
    "radial-gradient(ellipse 65% 52% at 45% 99%, " + c + " 0%, transparent 85%)",
    "linear-gradient(142deg, " + d + ", " + deep + ")",
  ].join(",");
}
export function spatialFieldOf(mesh: string[], palette: string[]) {
  if(mesh.length!==9)return fieldOf(palette);
  // The edge positions deliberately overscan the viewport. Different color
  // pools overlap in a soft, continuous field with no hard geometric edges.
  const points=[[9,12],[39,8],[91,10],[8,47],[51,42],[96,47],[3,95],[44,96],[92,92]];
  const [a,b,c,d]=palette.length===4?palette:neutral;
  return [
    ...mesh.map((color,i)=>"radial-gradient(ellipse "+(i===4?"57% 66%":"48% 60%")+" at "+points[i]![0]+"% "+points[i]![1]+"%, "+color+" 0%, transparent 92%)"),
    "linear-gradient(132deg, "+a+", "+b+" 44%, "+c+" 73%, "+d+")"
  ].join(",");
}
export function Ambient({src, scope = "stage", spatial=false, active=true}: {src?: string | null; scope?: "stage" | "library";spatial?:boolean;active?:boolean}) {
  const [visible,setVisible]=useState(()=>!document.hidden);
  const color = useArtworkColor(src);
  const palette = color?.palette;
  const texture=useMemo(()=>{
    if(!spatial||color?.mesh?.length!==9)return null;
    // Exact Crystal 3×3 interpolation. Only a small hue-preserving polish
    // is applied to its original anchor values, not a different algorithm.
    const grid=polishedCrystalMesh(color.mesh);
    const size=64;
    const canvas=document.createElement("canvas");canvas.width=canvas.height=size;
    const ctx=canvas.getContext("2d");if(!ctx)return null;
    const image=ctx.createImageData(size,size);
    image.data.set(meshPixels(grid,size));ctx.putImageData(image,0,0);
    return canvas.toDataURL("image/png");
  },[spatial,color?.mesh]);
  const gradient=spatial?spatialFieldOf(color?.mesh??[],palette??neutral):fieldOf(palette??neutral);
  const field=texture?'url("'+texture+'") center / 100% 100% no-repeat,'+gradient:gradient;
  const [layers, setLayers] = useState([field]);
  useEffect(() => {
    if (!palette && src) return; // retain the last decoded artwork through a track change
    setLayers(old => old.at(-1) === field ? old : [old[old.length-1], field]);
  }, [field, palette, src]);
  useEffect(()=>{
    if(!spatial)return;
    const sync=()=>setVisible(!document.hidden);
    sync();document.addEventListener("visibilitychange",sync);
    return ()=>document.removeEventListener("visibilitychange",sync);
  },[spatial]);
  return <div className="ambient" data-scope={scope} data-spatial={spatial} data-active={active&&visible} data-has-art={!!src} aria-hidden="true">
    {layers.map(background => <div className="ambient-field" key={background} style={{background}} />)}
    <div className="ambient-shade" />
  </div>;
}
