import { useQuery } from "@tanstack/react-query";
import { lyricsQuery } from "@/lib/lyricsQuery";
import { exactCaptions, albumTitle, type Track } from "@/lib/types";
import { playerStore } from "@/store/player";
import { Popover } from "@base-ui/react/popover";
import { Menu } from "@base-ui/react/menu";
import { useRef, useState, useEffect, type CSSProperties, type ReactNode } from "react";
import { Check, Ellipsis, ChevronDown, Share, Disc3, MicVocal, Radio, AudioLines, Settings, LyricsProviderSymbol as ProviderListIcon } from "@/components/icons/SfIcons";
import { OpticalGlass, useOpaqueGlass } from "./OpticalGlass";
import { GlassPopupAnchor, GlassPopupSurface, useGlassPopup } from "@/components/liquid-glass/glass-popup";
import { AnimatePresence, motion } from "motion/react";

import { artistLink, albumLink } from "@/components/music/links";
import { go } from "./Music";
import { change, useOptions } from "@/store/preferences";

export function LyricsSource() {
  const track = playerStore.current;
  return track ? <TrackOptions key={track.id} track={track} /> : null;
}

function TrackOptions({ track }: { track: Track }) {
  const prefs = useOptions();
  const live = exactCaptions(track);
  const [sources, showSources] = useState(false);
  const [open, setOpen] = useState(false);
  const automatic = useQuery({ ...lyricsQuery(track), enabled: open && sources && !live });
  const actual = useQuery({...lyricsQuery(track,prefs.source),enabled:open&&!live});
  const actualSheet=actual.data?.primary;
  const actualId=actualSheet?.providerId||automatic.data?.available?.find(s=>s.label===actualSheet?.source)?.id||"";
  const actualLabel=actualSheet?.source||(actual.isFetching?"Finding source…":"No source");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  useEffect(() => {
    if (!open) {
      showSources(false);
      return;
    }
    function place() {
      const el = root.current;
      if (!el) return;
      const right = el.getBoundingClientRect().right;
      const width = Math.min(300, innerWidth * 0.86);
      el.style.setProperty(
        "--sheet-right",
        Math.min(0, right - width - 12) + "px",
      );
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);
  return (
    <div
      ref={root}
      className="player-options"
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          root.current?.querySelector("button")?.focus();
        }
      }}
    >
      <button
        title="Player options"
        aria-label="Player options"
        className="source-pill"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis size={20} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="group" aria-label="Player options"
            key={sources ? "providers" : "controls"}
            className={
              "vy-pane more-sheet" + (sources ? " provider-sheet" : "")
            }
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
          >
            {sources && !live ? (
              <>
                <strong>Lyrics Source · {actualLabel}</strong>
                <div className="source-list">
                  {(automatic.data?.available || [])
                    .map(({id, label, sync}) => (
                      <button
                        key={id}
                        aria-pressed={actualId === id}
                        onClick={() => {
                          change({ source: id });
                          setOpen(false);
                        }}
                      >
                        {label}
                        {sync && <small>{sync}</small>}
                        {actualId === id && <Check size={16} />}
                      </button>
                    ))}
                  {prefs.source && <button onClick={()=>{change({source:""});setOpen(false)}}>Use best available</button>}
                </div>
              </>
            ) : (
              <>
                <div className="compact-actions">
                  <button onClick={()=>playerStore.toggleFavorite(track)}>{playerStore.isFavorite(track.id) ? "Remove from Favorites" : "Add to Favorites"}</button>
                  <button aria-pressed={playerStore.shuffle} onClick={()=>playerStore.toggleShuffle()}>Shuffle</button>
                  <button aria-pressed={!!playerStore.repeat} onClick={()=>playerStore.cycleRepeat()}>Repeat {playerStore.repeat===2 ? "one" : ""}</button>
                </div>
                <button disabled={!!live} onClick={() => showSources(true)}>
                  Lyrics Source ·{" "}
                  {live ? "YouTube captions" : actualLabel}
                </button>
                <div className="line-options">
                  {(["staggered", "uniform", "instant"] as const).map(
                    (lineMotion) => (
                      <button
                        key={lineMotion}
                        aria-pressed={prefs.lineMotion === lineMotion}
                        onClick={() => change({ lineMotion })}
                      >
                        {lineMotion}
                      </button>
                    ),
                  )}
                </div>
                {(["liveArtwork", "noBlur"] as const).map((key) => (
                  <button
                    key={key}
                    role="switch"
                    aria-checked={prefs[key]}
                    onClick={() => change({ [key]: !prefs[key] })}
                  >
                    {key === "liveArtwork" ? "Live Artwork" : "Disable blur"}
                    <span className="studio-switch" data-on={prefs[key]}><i/></span>
                  </button>
                ))}
                <label>
                  Sync {prefs.offset} ms
                  <input
                    type="range"
                    min="-3000"
                    max="3000"
                    step="50"
                    value={prefs.offset}
                    onChange={(e) => change({ offset: e.target.valueAsNumber })}
                  />
                </label>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// On a slow GPU the optical morph must never leave an unreadable menu.
// Give the engine its full spring animation; if the list cannot settle, use
// the same regular material statically without changing Base UI state/focus.
function useSalonMenuFallback(open:boolean,enabled:boolean,selector:string){
  const [staticGlass,setStaticGlass]=useState(false);
  useEffect(()=>{
    if(!open){const reset=window.setTimeout(()=>setStaticGlass(false),400);return ()=>clearTimeout(reset);}
    if(!enabled)return;
    const watch=window.setTimeout(()=>{
      const panel=document.querySelector(selector);
      const list=panel?.querySelector<HTMLElement>("[data-glass-list]");
      if(!panel||!list)return;
      const style=getComputedStyle(list);
      const blur=Number(style.filter.match(/blur\(([^p]+)px\)/)?.[1]||0);
      if(!panel.hasAttribute("data-glass-ready")||Number(style.opacity)<.93||blur>1.5||panel.hasAttribute("data-glass-arriving"))setStaticGlass(true);
    },1800);
    return ()=>clearTimeout(watch);
  },[open,enabled,selector]);
  return staticGlass;
}

// A context-specific, direct lyrics source selector: not buried in playback options.
export function StageLyricsSource({track,desktop=false,iconOnly=false,leadingControl}: {track: Track;desktop?:boolean;iconOnly?:boolean;leadingControl?:ReactNode}) {
  const prefs = useOptions();
  const opaque = useOpaqueGlass();
  const glass = useGlassPopup({opening:"grow",from:desktop?"top":"bottom",tempo:"quick",appearance:desktop?"salon":"vyune"});
  const [open,setOpen] = useState(false);
  const fallback=useSalonMenuFallback(open,desktop&&!iconOnly&&!opaque,".salon-source-menu");
  // A dense provider list is a regular glass surface, not a stretched bubble.
  // Keep it readable immediately, including when the renderer is slow.
  const useMorph=!opaque&&!fallback&&!iconOnly;
  const live = exactCaptions(track);
  const automatic = useQuery({...lyricsQuery(track), enabled:!live&&(open||!prefs.source)});
  // Display the sheet that is being rendered, not the preference or the
  // auto resolver's best candidate. During a switch, keepPreviousData still
  // renders the previous sheet, so the attribution remains honest.
  const selected=useQuery({...lyricsQuery(track,prefs.source), enabled:!live});
  const available=automatic.data?.available||selected.data?.available||[];
  const providers=automatic.data?.providers||selected.data?.providers||[];
  const sheet=selected.data?.primary;
  const applied=sheet?.providerId || [...available,...providers].find(item=>item.label===sheet?.source)?.id || "";
  const current=sheet?.source || (selected.isFetching?"Finding source…":"No source");
  const requested=providers.find(item=>item.id===prefs.source)?.label||prefs.source;
  // The registry lists configured providers, while available lists successful
  // matches for THIS song. Never imply an untested provider has synced lyrics.
  const candidates = [...available.filter(item=>item.id).map(item=>({...item,disabled:false})),
    ...providers.filter(item=>!available.some(a=>a.id===item.id)).map(item=>({id:item.id,label:item.label,sync:item.configured?"Try":"Unavailable",disabled:!item.configured}))];
  const capsule=(provider:ReactNode,label:string)=><div className="prism-lyrics-module">
    <div className="prism-lyrics-capsule" data-vy-material="stage-control" data-glass-host>
      <OpticalGlass kind="salon-control"/>
      {leadingControl}{provider}
    </div>
    <span className="crystal-active-provider" aria-live="polite">{label}</span>
  </div>;
  if (live) return iconOnly
    ? capsule(<button type="button" className="salon-provider-trigger" aria-label="Lyrics source: YouTube captions" title="YouTube captions are the source for this performance" disabled><ProviderListIcon size={23}/></button>,"YouTube captions")
    : <span className="studio-source-chip studio-compact-source" aria-label="Lyrics source: YouTube captions">YouTube captions</span>;
  const menu=<Menu.Root open={open} onOpenChange={setOpen}>
    <Menu.Trigger data-glass-host={useMorph?true:undefined} className={"studio-source-chip studio-compact-source stage-source-trigger"+(iconOnly?" salon-provider-trigger":"")} aria-label="Lyrics source" title={iconOnly?"Lyrics providers • "+current:"Choose lyrics source"}>
      {useMorph && <GlassPopupAnchor popup={glass}/>}
      {iconOnly?<ProviderListIcon size={23}/>:<><strong>{current}</strong><ChevronDown size={12}/></>}
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner className="studio-options-anchor" side={iconOnly?"top":desktop?"bottom":"top"} align={iconOnly?"start":"end"} sideOffset={8}>
        <Menu.Popup className={"studio-options-popup studio-source-popup studio-glass studio-slim-menu studio-liquid-menu"+(desktop?" salon-source-menu":"")+(iconOnly?" salon-corner-provider shared-salon-surface":"")} data-glass-host
          data-vy-material={desktop?"stage-menu":undefined} data-glass-popup={useMorph?"":undefined} data-glass-skip={useMorph?"":undefined} aria-label="Choose lyrics source">
          {useMorph?<GlassPopupSurface popup={glass}/>:!opaque?<OpticalGlass kind={desktop?"stage-menu":"menu"}/>:null}
          <div className="crystal-source-header"><small>LYRICS SOURCE</small><strong aria-live="polite">{current}</strong><span>{sheet?(selected.isPlaceholderData?"Switching source…":prefs.source?"Manual selection":"Best available match"):(requested?requested+" · no matching sheet":"No matching sheet")}</span></div>
          <Menu.RadioGroup data-glass-list="" className="studio-source-radio-list" value={applied} onValueChange={source=>{change({source});setOpen(false)}}>
            {candidates.map(({id,label,sync,disabled},i)=>
              <Menu.RadioItem key={id||"auto"} value={id} disabled={disabled} className="studio-source-option" style={{"--glass-i":i} as CSSProperties}>
                <span className="studio-source-check"><Menu.RadioItemIndicator><Check size={15}/></Menu.RadioItemIndicator></span>
                <span className="studio-source-option-text"><strong>{label}</strong></span>
                {sync&&<small className="studio-sync-badge">{sync}</small>}
              </Menu.RadioItem>)}
          </Menu.RadioGroup>
          {prefs.source && <Menu.Item className="crystal-source-reset" onClick={()=>{change({source:""});setOpen(false)}}>Use best available</Menu.Item>}
          {automatic.isFetching && <div className="studio-source-status" role="status">Finding sources…</div>}
          {automatic.isError && <Menu.Item className="studio-source-option" onClick={()=>void automatic.refetch()}>Retry source lookup</Menu.Item>}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
  return iconOnly?capsule(menu,current):<div className="stage-provider-control">{menu}</div>;
}

// Advanced appearance settings only. Everyday controls live on the player.
export function StageOptions({desktop=false,track}: {desktop?:boolean;track?:Track}={}) {
  return desktop&&track?<SalonOptions track={track}/>:<CompactStageOptions/>;
}
function CompactStageOptions() {
  const prefs = useOptions();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(() => matchMedia("(max-width:720px)").matches);
  useEffect(() => {
    const mq = matchMedia("(max-width:720px)");
    const update = () => setCompact(mq.matches);
    mq.addEventListener("change",update);
    return () => mq.removeEventListener("change",update);
  },[]);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger data-glass-host className="studio-more studio-glass" aria-label="Player options"><OpticalGlass/><Ellipsis size={20}/></Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="studio-options-anchor" side={compact?"top":"right"} align="end" sideOffset={12}>
          <Popover.Popup data-glass-host className="studio-options-popup studio-display-popup studio-glass" aria-label="Appearance and lyric settings">
            <OpticalGlass kind="menu"/>
            <div className="studio-options-heading"><Popover.Title>Appearance & lyrics</Popover.Title></div>
            <div className="studio-option-list">
              <span className="studio-option-label">Line motion</span>
              <div className="studio-option-segment">
                {(["staggered","uniform","instant"] as const).map(lineMotion=><button key={lineMotion} type="button" aria-pressed={prefs.lineMotion===lineMotion} onClick={()=>change({lineMotion})}>{lineMotion}</button>)}
              </div>
              {(["liveArtwork","noBlur"] as const).map(key=><button key={key} type="button" className="studio-option" role="switch" aria-checked={prefs[key]} onClick={()=>change({[key]:!prefs[key]})}>
                <span>{key==="liveArtwork"?"Live artwork":"Disable blur"}</span><span className="studio-switch" data-on={prefs[key]}><i/></span>
              </button>)}
              <label className="studio-volume-row"><span>Lyric sync <small>{prefs.offset} ms</small></span><input type="range" min="-3000" max="3000" step="50" value={prefs.offset} onChange={e=>change({offset:e.target.valueAsNumber})}/></label>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// Desktop platter: actual track navigation and existing player settings; no
// decorative unsupported quality claims. Base UI owns focus and positioning.
function SalonOptions({track}:{track:Track}) {
  const prefs=useOptions();
  const opaque=useOpaqueGlass();
  const [open,setOpen]=useState(false);
  // Keep the real stage pixels underneath the reading surface throughout
  // its existing Base UI enter/exit motion. The older opaque raster morph
  // covered the local ambient mesh while the panel was open.
  const artist=artistLink(track.artistIds?.[0],track.artists[0]||"");
  const album=albumLink(track);
  const closeGo=(url:string)=>{setOpen(false);playerStore.setFullscreen(false);go(url);};
  const share=async()=> {
    try{await navigator.clipboard.writeText(location.origin+"/t/"+encodeURIComponent(track.id));playerStore.showToast("Link copied");setOpen(false);}
    catch{playerStore.showToast("Could not copy link");}
  };
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger data-glass-host className="studio-more studio-glass salon-more" data-vy-material="stage-control" aria-label="Player options">
      {!opaque&&<OpticalGlass kind="salon-control"/>}<Ellipsis size={22}/>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner className="studio-options-anchor" side="left" align="start" sideOffset={12}>
        <Popover.Popup className="studio-options-popup studio-glass salon-menu" data-glass-host data-vy-material="stage-menu"
          aria-label="Appearance and lyric settings">
          {!opaque&&<OpticalGlass kind="stage-menu"/>}
          <div className="salon-menu-list" data-glass-list="">
            <button className="salon-share-action" data-glass-item="" style={{"--glass-i":0} as CSSProperties} onClick={()=>void share()}><Share/><span>Copy song link</span></button>
            <div className="salon-menu-rule" role="separator"/>
            <button className="salon-menu-action" data-glass-item="" style={{"--glass-i":1} as CSSProperties} onClick={()=>closeGo(album)}><Disc3/><span><strong>Open album</strong><small>{albumTitle(track)||track.title}</small></span></button>
            {artist&&<button className="salon-menu-action" data-glass-item="" style={{"--glass-i":2} as CSSProperties} onClick={()=>closeGo(artist)}><MicVocal/><span><strong>Open artist</strong><small>{track.artists.join(", ")}</small></span></button>}
            <button className="salon-menu-action" data-glass-item="" style={{"--glass-i":3} as CSSProperties} onClick={()=>{setOpen(false);void playerStore.startRadio(track);}}><Radio/><span><strong>Start radio</strong></span></button>
            <div className="salon-menu-rule" role="separator"/>
            <button className="salon-menu-action" role="switch" aria-checked={prefs.liveArtwork} data-glass-item="" style={{"--glass-i":4} as CSSProperties} onClick={()=>change({liveArtwork:!prefs.liveArtwork})}>
              <Disc3/><span><strong>Live artwork</strong></span><span className="studio-switch" data-on={prefs.liveArtwork}><i/></span>
            </button>
            <button className="salon-menu-action" role="switch" aria-checked={!prefs.noBlur} data-glass-item="" style={{"--glass-i":5} as CSSProperties} onClick={()=>change({noBlur:!prefs.noBlur})}>
              <AudioLines/><span><strong>Lyrics blur</strong></span><span className="studio-switch" data-on={!prefs.noBlur}><i/></span>
            </button>
            <div className="salon-menu-rule" role="separator"/>
            <div className="salon-menu-settings" data-glass-item="" style={{"--glass-i":6} as CSSProperties}>
              <div className="salon-setting-title"><Settings/><span>Line motion</span></div>
              <div className="studio-option-segment">{(["staggered","uniform","instant"] as const).map(lineMotion=><button key={lineMotion} type="button" aria-pressed={prefs.lineMotion===lineMotion} onClick={()=>change({lineMotion})}>{lineMotion}</button>)}</div>
              <label className="studio-volume-row"><span>Lyric sync <small>{prefs.offset} ms</small></span><input type="range" min="-3000" max="3000" step="50" value={prefs.offset} onChange={e=>change({offset:e.target.valueAsNumber})}/></label>
            </div>
          </div>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}
