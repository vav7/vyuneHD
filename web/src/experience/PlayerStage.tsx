import { playerSpring, selectionSpring, useDesktopSalon } from "./motion";

import { useQuery } from "@tanstack/react-query";
import { api, mvQueryKey } from "@/lib/api";
import { change, useOptions } from "@/store/preferences";
import { useLayoutEffect } from "react";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronDown, Maximize, Minimize, StageViewSymbol } from "@/components/icons/SfIcons";
import { playerStore as p, trackArtwork } from "@/store/player";
import type { CSSProperties } from "react";
import { useArtworkColor } from "@/lib/artworkColor";
import { coverFeatherURL } from "@/lib/coverFeather";
import type { Track } from "@/lib/types";
import { Ambient } from "./Ambient";
import { OpticalGlass } from "./OpticalGlass";
import { Art, Tracks } from "./Music";
import { Transport } from "./Transport";
import { Lyrics, LyricStrip } from "./Lyrics";
import { StageLyricsSource } from "./Options";
import { usePanel } from "./panel";
import MotionCover from "./MotionCover";

// A focus view is a mode, not a timer that starts with visible chrome.
// Explicit cover/background taps and keyboard navigation reveal controls;
// lyric seeking, scrolling and passive pointer movement never wake them.
function useStageVisibility(isLyrics: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const [revealed,setRevealed] = useState(false);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const chrome = ".stage-command-bar,.stage-controls,.salon-window-tools,.salon-focus-tools,.salon-lyric-tools";
    // Clear stale focus on the mode button before making the layer inert.
    if(isLyrics) {setRevealed(false);el.focus({preventScroll:true});}
    // Explicitly revealed controls remain available until the user taps
    // the cover again. No race with a slow renderer or menu positioning.
    const wake = () => { if (isLyrics) setRevealed(true); };
    const click=(event:MouseEvent)=>{
      const target=event.target as HTMLElement;
      if(!isLyrics)return;
      if(target.closest(chrome)) {wake();return;}
      if(target.closest(".studio-lyrics-panel")) return;
      // Toggle from the artwork; tapping a lyric still seeks normally.
      if(target.closest(".vy-poster")||target===el||target.closest(".vy-album")) {
        if(el.dataset.focusControls==="true"){
          el.focus({preventScroll:true});setRevealed(false);
        } else wake();
      }
    };
    const keyboard=(event:KeyboardEvent)=>{
      if(event.code==="Space"&&!event.repeat&&(event.target===el||event.target===el.parentElement)){
        event.preventDefault();p.toggle();return;
      }
      if(isLyrics&&(event.key==="Tab"||event.key==="Enter"&&event.target===el)) wake();
    };
    el.addEventListener("click",click);
    const focus=(event:FocusEvent)=>{if((event.target as HTMLElement).closest(chrome))wake();};
    el.addEventListener("focusin",focus);
    window.addEventListener("keydown",keyboard);
    return ()=>{
      el.removeEventListener("click",click);
      el.removeEventListener("focusin",focus);
      window.removeEventListener("keydown",keyboard);
    };
  },[isLyrics]);
  return {root,revealed};
}

function ScreenToggle() {
  const [expanded, setExpanded] = useState(false);
  const owned = useRef(false);
  useEffect(() => {
    const update = () => {
      setExpanded(!!document.fullscreenElement);
      if (!document.fullscreenElement) owned.current = false;
    };
    update();
    document.addEventListener("fullscreenchange", update);
    return () => {
      document.removeEventListener("fullscreenchange", update);
      if (owned.current && document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
    };
  }, []);
  if (!document.fullscreenEnabled) return null;
  return (
    <button
      aria-label={
        expanded ? "Exit browser fullscreen" : "Enter browser fullscreen"
      }
      onClick={async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else {
            await document.documentElement.requestFullscreen();
            owned.current = true;
          }
        } catch {
          setExpanded(!!document.fullscreenElement);
        }
      }}
    >
      {expanded ? <Minimize /> : <Maximize />}
    </button>
  );
}
export default function PlayerStage({ track }: { track: Track }) {
  const { view, lyrics, sidePanel: panel, toggleSidePanel } = usePanel();
  const mv = useQuery({
    queryKey: mvQueryKey(track),
    queryFn: ({ signal }) => api.resolveMv(track, signal),
    enabled: !track.isLive,
    retry: 1,

    staleTime: (query) => (query.state.data?.videoId ? 6 * 3600_000 : 300_000),
  });
  const { mv: watch } = useOptions();
  const videoId = mv.data?.videoId;
  const watching = watch === track.id;
  const [expanded, setExpanded] = useState(false);
  const [editingQueue, setEditingQueue] = useState(false);
  const ready = !!videoId;
  const cinema = ready && watching && expanded && !lyrics && !panel;
  useEffect(() => {
    if (!cinema) return;
    const collapse = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        document.querySelector(".more-sheet,.inline-volume,.studio-options-popup")
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      setExpanded(false);
    };
    window.addEventListener("keydown", collapse, true);
    return () => window.removeEventListener("keydown", collapse, true);
  }, [cinema]);
  function selectMode(mode: "Art" | "Lyrics" | "MV" | "Up Next") {
    setExpanded(false);
    if (mode !== "Up Next") setEditingQueue(false);
    change({ mv: mode === "MV" ? track.id : null });
    if (mode === "Up Next") {
      if(panel !== "up-next") {
        view(false, false);
        toggleSidePanel("up-next");
      }
    } else view(mode === "Lyrics", mode !== "MV");
  }
  useLayoutEffect(() => {
    setExpanded(false);
  }, [track.id]);
  const desktop = useDesktopSalon();
  const artColors=useArtworkColor(trackArtwork(track))?.palette;
  const focusLyrics = lyrics && panel !== "up-next";
  const {root,revealed} = useStageVisibility(focusLyrics);
  const hidden = focusLyrics && !revealed;
  const modeNow = panel === "up-next" ? "Up Next" : focusLyrics ? "Lyrics" : watching ? "MV" : "Art";
  const salonArt=desktop&&modeNow==="Art";
  const feather=salonArt?coverFeatherURL():null;
  const modes=<div className="salon-view-tabs" data-vy-material="stage-control" data-glass-host role="group" aria-label="Player view">
    {!hidden&&<OpticalGlass kind="salon-control"/>}
    {(["Art","MV"] as const).map(mode=><button type="button" key={mode}
      aria-label={mode} aria-pressed={modeNow===mode} onClick={()=>selectMode(mode)}>
      {modeNow===mode&&<motion.span layoutId="salon-view" className="salon-view-current" transition={selectionSpring}/>}
      <StageViewSymbol mode={mode} active={modeNow===mode}/><span>{mode==="Art"?"Artwork":"Video"}</span>
    </button>)}
  </div>;
  const queueControl=<button type="button" aria-label="Up Next" aria-pressed={modeNow==="Up Next"} className="salon-queue-toggle" data-vy-material="stage-native" onClick={()=>selectMode(modeNow==="Up Next"?"Art":"Up Next")}><StageViewSymbol mode="Up Next" active={modeNow==="Up Next"}/><span>Up Next</span></button>;
  useEffect(()=>{
    const stage=root.current;
    const field=stage?.querySelector(".ambient");
    if(!stage||!field)return;
    let pending=0;
    const refresh=()=>stage.querySelectorAll("[data-glass-host]").forEach(node=>node.dispatchEvent(new Event("glass-backdrop-refresh")));
    const schedule=()=>{refresh();clearTimeout(pending);pending=window.setTimeout(refresh,1150);};
    const observer=new MutationObserver(schedule);
    observer.observe(field,{childList:true});
    schedule();
    return ()=>{observer.disconnect();clearTimeout(pending);};
  },[root,track.id]);

  return (
    <div
      ref={root}
      tabIndex={-1}
      data-cinema={cinema}
      data-focus-controls={focusLyrics ? revealed : undefined}
      data-idle={hidden}
      data-full-screen
      className="vy-full"
      data-salon={desktop?"true":undefined}
      style={desktop?{"--salon-accent":artColors?.[0]??"#adc8e6","--salon-secondary":artColors?.[1]??"#8195b2", "--salon-cover-mask":feather?'url("'+feather+'")':undefined} as CSSProperties:undefined}
      data-view={
        watching && !lyrics && !panel
          ? "mv"
          : panel === "up-next"
            ? "queue"
            : lyrics
              ? "lyrics"
              : "art"
      }
    >
      <div className="stage-backdrop">
        <Ambient src={trackArtwork(track)} spatial={desktop}/>

      </div>
      {watching && !videoId && (
        <div className="film-status" role="status">
          {track.isLive ? "No verified music video reference" : mv.isFetching ? "Finding the official video…" : mv.isError ? "Video lookup temporarily unavailable" : "No verified official music video found"}
          {mv.isError && <button type="button" onClick={()=>void mv.refetch()}>Retry</button>}
          {!mv.isFetching && <button type="button" onClick={()=>selectMode("Art")}>Back to artwork</button>}
        </div>
      )}
      {desktop ? <div className="salon-window-tools" inert={hidden} aria-hidden={hidden||undefined}>
        <button className="salon-window-button" data-vy-material="stage-native" aria-label="Minimize player" title="Minimize player" onClick={()=>p.setFullscreen(false)}><ChevronDown/></button>
        <ScreenToggle/>
      </div> : <nav className="stage-command-bar studio-glass" data-glass-host role="group" aria-label="Player controls"
        inert={hidden} aria-hidden={hidden || undefined}>
        {!hidden && <OpticalGlass/>}
        <button className="stage-command-exit" aria-label="Minimize player" title="Minimize player" onClick={()=>p.setFullscreen(false)}><ChevronDown/></button>
        <span className="stage-command-divider" aria-hidden="true"/>
        <div className="stage-mode-row" role="group" aria-label="Player view">
          {(["Art","Lyrics","MV","Up Next"] as const).map(mode=>{
            const active=mode===modeNow;
            return <button key={mode} type="button" aria-label={mode} title={mode==="Art"?"Album artwork":mode==="MV"?"Music video":mode} aria-pressed={active} onClick={()=>selectMode(mode)}
              onKeyDown={e=>{
                const keys=["Art","Lyrics","MV","Up Next"] as const;
                if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
                e.preventDefault();
                const next=e.key==="Home"?0:e.key==="End"?3:(keys.indexOf(mode)+(e.key==="ArrowRight"?1:3))%4;
                selectMode(keys[next]!);
                (e.currentTarget.parentElement?.querySelectorAll("button")[next] as HTMLButtonElement)?.focus();
              }}>
              {active&&<motion.span className="stage-command-selection" layoutId="stage-mode" transition={selectionSpring}/>}
              <StageViewSymbol mode={mode} active={active}/>
              <span>{mode}</span>
            </button>;
          })}
        </div>
        <span className="stage-command-divider" aria-hidden="true"/>
        {focusLyrics && <StageLyricsSource key={track.id} track={track}/>}
        <ScreenToggle/>
      </nav>}
      {desktop&&focusLyrics&&<div className="salon-focus-tools" inert={hidden} aria-hidden={hidden||undefined}>
        {modes}{queueControl}
      </div>}
      {desktop&&<div className="salon-lyric-tools" role="group" aria-label="Lyrics controls" inert={hidden} aria-hidden={hidden||undefined}>
        <StageLyricsSource key={track.id} track={track} desktop iconOnly leadingControl={
          <button type="button" className="salon-lyric-toggle" aria-label="Lyrics" title={focusLyrics?"Return to artwork":"Open full lyrics"} aria-pressed={focusLyrics}
            onClick={()=>selectMode(focusLyrics?"Art":"Lyrics")}><StageViewSymbol mode="Lyrics" active={focusLyrics}/></button>
        }/>
      </div>}
      <div
        className="vy-album"
        data-mv={watching}
        data-mv-ready={watching && ready}
      >
        {salonArt&&<div className="salon-art-halo" aria-hidden="true"><Art item={track} size={212}/></div>}
        {focusLyrics && <div className="stage-art-radiosity" aria-hidden="true"><Art item={track} size={212}/></div>}
        <motion.div layoutId="vy-active-art" transition={playerSpring}
          style={{ borderRadius: cinema ? 0 : salonArt ? 15 : 12 }} className="vy-poster">
          {watching && videoId ? (
            <a className="official-reference" href={"https://www.youtube.com/watch?v="+videoId}
              target="_blank" rel="noopener noreferrer">
              <img src={mv.data?.thumbnail} alt="" />
              <span><strong>{mv.data?.title}</strong>{mv.data?.channel} · Open on YouTube ↗</span>
            </a>
          ) : <MotionCover key={track.id} track={track} />}
          {focusLyrics && <button type="button" className="focus-cover-trigger" aria-label={hidden?"Show player controls":"Hide player controls"} aria-expanded={!hidden}/>}
          {watching && videoId && (
            <button
              className="expand-mv"
              aria-label={cinema ? "Collapse video" : "Expand video"}
              onClick={() => {
                if (!cinema) view(false, false);
                setExpanded(!cinema);
              }}
            />
          )}
        </motion.div>
        {!lyrics && !watching && !panel && !salonArt && <LyricStrip key={track.id} track={track}/>}
        <div className="stage-transport-slot" inert={hidden} aria-hidden={hidden || undefined}>
          <Transport stage salon={desktop&&!focusLyrics}
            salonViews={desktop&&!focusLyrics?modes:undefined}
            salonQueue={desktop&&!focusLyrics?queueControl:undefined}
            salonLyric={salonArt?<LyricStrip key={track.id} track={track}/>:undefined}/>
        </div>
      </div>
      {panel === "up-next" ? (
        <section className="studio-queue-panel" data-editing={editingQueue} aria-label="Playback queue">
          <div className="studio-queue-heading">
            <div><h2>Up Next</h2><small>{p.queue.length} tracks in your queue</small></div>
            <button className="studio-queue-edit crystal-queue-edit" type="button" data-glass-host aria-pressed={editingQueue} onClick={()=>setEditingQueue(old=>!old)}>{desktop&&<OpticalGlass kind="salon-control"/>}{editingQueue?"Done":"Edit"}</button>
          </div>
          {desktop&&<div className="salon-queue-status"><span aria-hidden="true">∞</span><div><strong>AutoPlay</strong><small>{p.autoDj?"Similar music will follow your queue":"Only the songs you pick will play"}</small></div></div>}
          <Tracks tracks={p.queue} queue studioQueue={desktop}/>
        </section>
      ) : (
        lyrics && <section className="studio-lyrics-panel" aria-label="Lyrics">
          <div className="studio-lyrics-body"><Lyrics key={track.id} track={track}/></div>
        </section>
      )}
    </div>
  );
}
