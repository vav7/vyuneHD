import { useEffect, useState } from "react";
export const playerSpring = { type: "spring", stiffness: 320, damping: 32, mass: .85 } as const;
export const selectionSpring = { type: "spring", stiffness: 540, damping: 40 } as const;
export const fade = { duration: .22, ease: [.22, 1, .36, 1] } as const;

export function useDesktopSalon() {
  const query="(min-width:1000px) and (min-height:600px)";
  const [wide,setWide]=useState(()=>matchMedia(query).matches);
  useEffect(()=>{const media=matchMedia(query);const sync=()=>setWide(media.matches);media.addEventListener("change",sync);return ()=>media.removeEventListener("change",sync);},[]);
  return wide;
}
