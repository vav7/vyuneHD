// One shared, licensed WebGL2 engine already present in Vyune. The DOM stays
// authoritative for semantics and layout; the canvas is purely decorative.
import { lazy, Suspense, useEffect, useState, type RefObject } from "react";
import { useDesktopSalon } from "./motion";
import type { GlassOptics } from "@/components/liquid-glass/glass-layer";
const Layer = lazy(() => import("@/components/liquid-glass/glass-layer"));
const CLEAR: GlassOptics = {
  tintColor: "#10131b",
  bendMode: "bezel", bendDepth: .45, refraction: 1.85, dispersion: .07,
  rimShine: .62, saturation: 1.48, clearBlur: .3, clearBlurEdge: 1.15,
  frostMix: .22, frostEdge: .7, light: .72, rim: .65, bevel: .75,
  fresnel: .7, caustic: .42, reflection: .55, mirror: .25,
  borderColor: "#ffffff", borderAlpha: .16, borderWidth: .8,
  shadow: .42, shadowSoftness: .8, cursorLight: false,
};
const MENU: GlassOptics = {
  ...CLEAR, bendDepth: .42, refraction: 2.2, dispersion: .055,
  frostMix: .48, frostEdge: .82, rimShine: .79, shadow: .65,
  tintColor: "#242d3c", saturation: 1.52, borderAlpha: .27, light: .92,
};
const PRIMARY: GlassOptics = {
  ...CLEAR, rimShine: .76, refraction: 2.05, light: 1.05,
  tintColor: "#dae8f9", borderAlpha: .28, frostMix: .12,
};
export function useOpaqueGlass() {
  const [opaque,setOpaque]=useState(()=>document.documentElement.hasAttribute("data-opaque"));
  useEffect(()=>{
    const media=matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)");
    const sync=()=>setOpaque(document.documentElement.hasAttribute("data-opaque")||media.matches);
    sync();
    const observe=new MutationObserver(sync);
    observe.observe(document.documentElement,{attributes:true,attributeFilter:["data-opaque"]});
    media.addEventListener("change",sync);
    return ()=>{observe.disconnect();media.removeEventListener("change",sync);};
  },[]);
  return opaque;
}
const SALON:GlassOptics={
  ...CLEAR,tintColor:"#303030",bendDepth:.54,refraction:1.9,dispersion:.012,
  rimShine:.25,saturation:1.22,frostMix:.88,frostEdge:.78,light:.58,
  rim:.38,rimWidth:.8,bevel:.48,fresnel:.48,caustic:.08,reflection:.38,
  inner:.23,mirror:.38,borderAlpha:.10,borderWidth:.8,shadow:.12,
  lensMix:{core:.15,rim:.44,band:9},
  sceneMesh:{amount:.63,local:9,broad:28,contrast:.19,exposure:.90},
};
const STAGE_MENU:GlassOptics={
  ...SALON,tintColor:"#232323",bendDepth:.24,refraction:1.45,frostMix:.99,
  rimShine:.16,light:.42,rim:.23,bevel:.28,fresnel:.20,inner:.14,mirror:.21,
  lensMix:{core:.21,rim:.36,band:8},
  sceneMesh:{amount:.80,local:18,broad:50,contrast:.18,exposure:.70},
};

// Dark Dock and Regular Medium are distinct optical roles in the official
// design kit. These are Vyune's independent web profiles, not exported Apple
// renderer constants. Only the dense production lenses use per-pixel mixing.
const DOCK:GlassOptics={
  // A restrained reading capsule: native scene blur carries the color.
  // Refraction is soft, almost invisible at the center; no chrome trough.
  ...CLEAR,tintColor:"#242424",bendDepth:.40,refraction:1.55,dispersion:0,
  rimShine:.13,saturation:1.16,frostMix:.98,frostEdge:.95,light:.36,
  rim:.22,rimWidth:.68,bevel:.28,fresnel:.21,caustic:.03,reflection:.18,
  inner:.12,mirror:.12,borderAlpha:.06,borderWidth:.65,shadow:.04,
  lensMix:{core:.24,rim:.40,band:8},
  sceneMesh:{amount:.88,local:12,broad:36,contrast:.32,exposure:.75},
};
const SEARCH_FIELD:GlassOptics={
  ...CLEAR,tintColor:"#202020",bendDepth:.50,refraction:2.1,dispersion:.035,
  rimShine:.57,saturation:1.48,frostMix:.76,frostEdge:.48,light:.98,
  rim:.74,rimWidth:.85,bevel:1.02,fresnel:.95,caustic:.52,reflection:.79,
  inner:.82,mirror:.53,borderAlpha:.11,borderWidth:.72,shadow:.24,
  lensMix:{core:.32,rim:.82,band:12},
};
const SEARCH_MENU:GlassOptics={
  ...MENU,tintColor:"#1a1a1a",bendDepth:.09,refraction:2.1,dispersion:.025,
  rimShine:.65,saturation:1.38,frostMix:.77,frostEdge:.55,light:.84,
  rim:.82,bevel:1.05,inner:.72,reflection:.68,mirror:.44,borderAlpha:.12,shadow:.32,
  lensMix:{core:.40,rim:.83,band:9},
};
type GlassKind="control"|"menu"|"primary"|"dock"|"salon-control"|"shared-surface"|"search-field"|"search-menu"|"stage-menu";
type HostRef=RefObject<HTMLElement|null>;

/** Use native blur for continuous scene motion. Refresh sampled refraction
 * only after meaningful scene changes, capped by a trailing debounce.
 * No per-frame DOM capture, no observer on the glass canvas itself. */
function useOpticalSceneRefresh(hostRef:HostRef|undefined,enabled:boolean){
  useEffect(()=>{
    const host=hostRef?.current,frame=document.querySelector(".mc-frame");
    if(!enabled||!host||!frame)return;
    const page=frame.querySelector("#scrollable-page"),ambient=frame.querySelector(".ambient");
    let timer=0;
    const refresh=()=>{
      clearTimeout(timer);
      timer=window.setTimeout(()=>{
        if(host.isConnected&&!document.hidden&&host.getBoundingClientRect().width){
          host.dispatchEvent(new Event("glass-backdrop-refresh"));
        }
      },170);
    };
    const observer=new MutationObserver(records=>{
      if(records.some(r=>!host.contains(r.target)))refresh();
    });
    if(page)observer.observe(page,{childList:true,subtree:true});
    if(ambient)observer.observe(ambient,{childList:true});
    const theme=new MutationObserver(refresh);
    theme.observe(document.documentElement,{attributes:true,attributeFilter:["data-vy-theme"]});
    const imageLoad=(event:Event)=>{if(event.target instanceof HTMLImageElement&&!host.contains(event.target))refresh();};
    frame.addEventListener("load",imageLoad,true);
    frame.addEventListener("scroll",refresh,{capture:true,passive:true});
    window.addEventListener("resize",refresh,{passive:true});
    document.addEventListener("visibilitychange",refresh);
    refresh();
    return ()=>{
      clearTimeout(timer);observer.disconnect();theme.disconnect();
      frame.removeEventListener("load",imageLoad,true);
      frame.removeEventListener("scroll",refresh,true);
      window.removeEventListener("resize",refresh);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[hostRef,enabled]);
}
export function OpticalGlass({kind="control",hostRef}: {kind?:GlassKind;hostRef?:HostRef}) {
  const opaque=useOpaqueGlass();
  const dense=kind==="dock"||kind==="search-field"||kind==="search-menu";
  useOpticalSceneRefresh(hostRef,dense&&!opaque);
  if(opaque) return null;
  return <Suspense fallback={null}>
    <Layer material="clear"
      tint={kind==="stage-menu"?.11:kind==="dock"?.08:kind==="search-field"?.48:kind==="search-menu"?.39:kind==="salon-control"||kind==="shared-surface"?.14:kind==="menu"?.16:kind==="primary"?.10:.09}
      blur={kind==="stage-menu"?29:kind==="dock"?20:kind==="search-field"?18:kind==="search-menu"?24:kind==="shared-surface"?22:kind==="salon-control"?16:kind==="menu"?11:3}
      optics={kind==="stage-menu"?STAGE_MENU:kind==="dock"?DOCK:kind==="search-field"?SEARCH_FIELD:kind==="search-menu"?SEARCH_MENU:kind==="salon-control"||kind==="shared-surface"?SALON:kind==="menu"?MENU:kind==="primary"?PRIMARY:CLEAR}
      backdrop={kind==="dock"||kind==="search-field"?".mc-frame":kind==="shared-surface"||kind==="search-menu"?"body":".vy-full"}
      except="[data-glass-host],.studio-mode-highlight"
      live={false} swell={false} pull={false}/>
  </Suspense>;
}

/** A single real renderer, shared by library surfaces on desktop. */
export function DesktopSurfaceGlass({kind="shared-surface",hostRef}:{kind?:"shared-surface"|"search-field"|"search-menu";hostRef?:HostRef}={}){
  const desktop=useDesktopSalon();
  return desktop?<OpticalGlass kind={kind} hostRef={hostRef}/>:null;
}
