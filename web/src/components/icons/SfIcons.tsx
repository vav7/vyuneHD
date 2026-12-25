// Vyune's original cross-platform optical symbol set. Shared 24-point grid,
// rounded terminals and consistent optical stroke; no native SF asset files.
import type { SVGProps, ReactNode } from "react";
import { FAVORITE_STAR_PATH } from "./symbolGeometry";
type Props = SVGProps<SVGSVGElement> & { size?: number | string };
function Glyph({size=24,children,...props}:Props&{children:ReactNode}) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width={size} height={size}
    fill="none" stroke="currentColor" strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round" {...props}>{children}</svg>;
}
function symbol(mark:ReactNode,name?:string){return (props:Props)=><Glyph data-vy-symbol={name} {...props}>{mark}</Glyph>;}
export const ChevronDown=symbol(<path d="m6.1 9.5 5.9 5.9 5.9-5.9"/>);
export const ChevronLeft=symbol(<path d="m14.7 5.4-6.6 6.6 6.6 6.6"/>);
export const ChevronRight=symbol(<path d="m9.3 5.4 6.6 6.6-6.6 6.6"/>);
export const ChevronUpDown=symbol(<path d="m7.5 9 4.5-4.5L16.5 9m-9 6 4.5 4.5 4.5-4.5"/>);
export const Play=symbol(<path fill="currentColor" stroke="none" d="M7 4.8c0-1.1 1.2-1.7 2.2-1.1l12 7.3c.9.5.9 1.6 0 2.2l-12 7.2c-1 .6-2.2 0-2.2-1.1Z"/>);
export const Shuffle=(props:Props)=><PlaybackLine kind="shuffle" {...props}/>;
export const Repeat=(props:Props)=><PlaybackLine kind="repeat" {...props}/>;
export const Repeat1=(props:Props)=><PlaybackLine kind="repeat1" {...props}/>;
export const Radio=symbol(<><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M8.3 8a5.6 5.6 0 0 0 0 8m7.4-8a5.6 5.6 0 0 1 0 8M5.4 5a9.8 9.8 0 0 0 0 14m13.2-14a9.8 9.8 0 0 1 0 14"/></>);
export const Menu=symbol(<path d="M4.4 6.5h15.2M4.4 12h15.2M4.4 17.5h15.2"/>,"three-lines");
// A compact source/filter glyph: three centered strokes form a tapered silhouette.
export const LyricsProviderSymbol=symbol(<path d="M3.9 6.6h16.2M6.9 12h10.2M9.4 17.4h5.2"/>,"lyrics-provider");
export const QueueGrip=symbol(<path d="M5 9.3h14M5 14.7h14"/>,"queue-grip");
export const X=symbol(<path d="m6 6 12 12m0-12L6 18"/>);
export const House=symbol(<path d="M3.1 10.5 11 3.8c.6-.5 1.4-.5 2 0l7.9 6.7v9.1c0 .7-.5 1.2-1.2 1.2h-4.8v-6.2H9.1v6.2H4.3c-.7 0-1.2-.5-1.2-1.2Z"/>,"home");
export const LayoutGrid=symbol(<><rect x="3.1" y="3.1" width="7.5" height="7.5" rx="1.9"/><rect x="13.4" y="3.1" width="7.5" height="7.5" rx="1.9"/><rect x="3.1" y="13.4" width="7.5" height="7.5" rx="1.9"/><rect x="13.4" y="13.4" width="7.5" height="7.5" rx="1.9"/></>,"grid");
export const Search=symbol(<><circle cx="10.15" cy="10.15" r="6.95"/><path d="m15.65 15.65 5 5"/></>,"search");
export const Settings=symbol(<><path d="m10 2.8 4 .1.8 3 1.5.8 2.9-.8 2 3.4-2 2.2v1.8l2 2.2-2 3.4-2.9-.8-1.5.8-.8 3-4-.1-.8-3-1.5-.8-2.9.8-2-3.4 2-2.2v-1.8l-2-2.2 2-3.4 2.9.8 1.5-.8Z"/><circle cx="12" cy="12" r="3.3"/></>);
export const AudioLines=symbol(<path d="M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4"/>);
export const Ellipsis=symbol(<g fill="currentColor" stroke="none"><circle cx="5.2" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="18.8" cy="12" r="1.8"/></g>);
export const Music2=symbol(<><path d="M9.4 17.1V5.6l10-2v11.5"/><ellipse cx="6.4" cy="17.9" rx="3.1" ry="2.2" fill="currentColor" stroke="none"/><ellipse cx="16.4" cy="15.9" rx="3.1" ry="2.2" fill="currentColor" stroke="none"/></>);
export const ArrowUp=symbol(<path d="M12 20V4m-6 6 6-6 6 6"/>);
export const ArrowDown=symbol(<path d="M12 4v16m-6-6 6 6 6-6"/>);
export const Check=symbol(<path d="m5.5 12.2 4.2 4.2 8.8-9.2"/>);
export const Maximize=symbol(<path d="M13.8 4H20v6.2m0-6.2-6.1 6.1M10.2 20H4v-6.2m0 6.2 6.1-6.1"/>);
export const Minimize=symbol(<path d="M20 4l-6.2 6.2M20 10.2h-6.2V4M4 20l6.2-6.2M4 13.8h6.2V20"/>);
export const Disc3=symbol(<><path d="M7.5 3.3h9M5.8 6h12.4"/><rect x="4" y="8.3" width="16" height="12.6" rx="2.6"/></>,"album");
export const Link2=symbol(<><path d="m10.8 7.8 2.7-2.7a4.1 4.1 0 0 1 5.8 5.8l-2.7 2.7m-3.4 2.6-2.7 2.7a4.1 4.1 0 0 1-5.8-5.8l2.7-2.7m1.7 4.7 5.8-5.8"/></>);
export const ListEnd=symbol(<><path d="M4 5.5h16M4 11h16m-5 6h7m-3.5-3.5v7"/><path d="M4 17h7"/></>);
export const ListStart=symbol(<><path d="M9 5.5h12M9 12h12M9 18.5h12"/><path fill="currentColor" stroke="none" d="M2.5 3.2v4.6l4.5-2.3Z"/></>);
export const MicVocal=symbol(<><path d="m8 10.3-5 8a1.6 1.6 0 0 0 2.2 2.2l8-5"/><path d="m9.2 9.2 5.6 5.6"/><circle cx="15.4" cy="8.6" r="5.1" fill="currentColor" stroke="none"/><path d="m12.3 5.5 6.2 6.2" stroke="#0005" strokeWidth="1"/></>);
function speaker(kind:"none"|"low"|"high"|"mute"){return symbol(<><path fill="currentColor" stroke="none" d="M3.2 8.8h4.2l5-4.3c.7-.6 1.6-.1 1.6.8v13.4c0 .9-.9 1.4-1.6.8l-5-4.3H3.2c-.6 0-1-.5-1-1.1V9.9c0-.6.4-1.1 1-1.1Z"/>{kind==="low"||kind==="high"?<path d="M16.4 8.2a5.5 5.5 0 0 1 0 7.6"/>:null}{kind==="high"?<path d="M19.3 5.4a9.3 9.3 0 0 1 0 13.2"/>:null}{kind==="mute"?<path d="m17 9 4.8 6m0-6L17 15"/>:null}</>);}
export const Volume=speaker("none");
export const Volume1=speaker("low");
export const Volume2=speaker("high");
export const VolumeX=speaker("mute");
export const Info=symbol(<><circle cx="12" cy="12" r="9"/><path d="M12 11.2v5.1"/><circle cx="12" cy="7.6" r="1.2" fill="currentColor" stroke="none"/></>);
export const Share=symbol(<><path d="M12 14V2.8m-4 4 4-4 4 4M8 9H5.9A2.9 2.9 0 0 0 3 11.9v6.4A2.7 2.7 0 0 0 5.7 21h12.6a2.7 2.7 0 0 0 2.7-2.7v-6.4A2.9 2.9 0 0 0 18.1 9H16"/></>);
export const List=symbol(<><path strokeWidth="2.15" d="M8 5.6h12.5M8 12h12.5M8 18.4h12.5"/><g fill="currentColor" stroke="none"><circle cx="3.7" cy="5.6" r="1.55"/><circle cx="3.7" cy="12" r="1.55"/><circle cx="3.7" cy="18.4" r="1.55"/></g></>,"queue");
export const LyricsSymbol=({active=false,...props}:Props&{active?:boolean})=><StudioGlyph {...props} mode="Lyrics" active={active}/>;
export const LyricsSourceSymbol=(props:Props)=><StudioGlyph {...props} mode="Lyrics" active/>;
export const AutomaticSymbol=symbol(<><path d="m5 19 10-10m-7 7 3 3M16 3v4m-2-2h4m3 7v4m-2-2h4M5 3v4M3 5h4"/></>);
// Original optical symbols, drawn on a common 24-point grid and sized by
// perceived mass rather than the viewBox. Alternate states use enclosed fills.
// Original quotation bubble: two readable curved closing quotes and a
// lower-left speech tail. Shape shared across all lyrics entry points.
const QUOTE_BUBBLE="M6.1 3.1h11.8a4.9 4.9 0 0 1 4.9 4.9v6.15a4.9 4.9 0 0 1-4.9 4.9h-6.1l-4.85 3.65a.8.8 0 0 1-1.29-.67v-3H6.1a4.9 4.9 0 0 1-4.9-4.9V8a4.9 4.9 0 0 1 4.9-4.9Z";
const QUOTE_PAIR="M9.2 7.5c-1.45 0-2.5 1.09-2.5 2.42 0 1.38.99 2.38 2.27 2.38h.45c-.28.95-1.02 1.65-2.2 2.1v1.28c2.7-.44 4.48-2.66 4.48-5.45 0-1.7-1.02-2.73-2.5-2.73ZM15.5 7.5c-1.45 0-2.5 1.09-2.5 2.42 0 1.38.99 2.38 2.27 2.38h.45c-.28.95-1.02 1.65-2.2 2.1v1.28c2.7-.44 4.48-2.66 4.48-5.45 0-1.7-1.02-2.73-2.5-2.73Z";
function QuoteBubbleShape({active}:{active:boolean}){
  // The fill variant's punched quotation marks have the same optical area
  // as the inactive version; no ambiguous square dots or center tail.
  return <g data-vy-lyrics-symbol={active?"filled":"outline"}>
    {active?<path d={QUOTE_BUBBLE+QUOTE_PAIR} fill="currentColor" fillRule="evenodd" stroke="none"/>:
    <><path d={QUOTE_BUBBLE} fill="none" strokeWidth="1.85" strokeLinejoin="round"/><path d={QUOTE_PAIR} fill="currentColor" stroke="none"/></>}
  </g>;
}
type StageMode = "Art"|"Lyrics"|"MV"|"Up Next";
function StudioGlyph({mode,active,size=24,...props}:Props&{mode:StageMode;active:boolean}) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.08" strokeLinecap="round" strokeLinejoin="round" {...props}>
    {mode==="Art"&&(active ? <path fill="currentColor" stroke="none" fillRule="evenodd" d="M5.5 3.3h13A3.2 3.2 0 0 1 21.7 6.5v11a3.2 3.2 0 0 1-3.2 3.2h-13a3.2 3.2 0 0 1-3.2-3.2v-11a3.2 3.2 0 0 1 3.2-3.2Zm11.2 3.9a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2ZM4.4 17.5l5.1-5.9a1.2 1.2 0 0 1 1.8 0l3.3 3.8 1.9-2.1a1 1 0 0 1 1.5 0l1.7 2.1v2.2a1 1 0 0 1-1.1 1.1H5.5a1 1 0 0 1-1.1-1.2Z"/> : <><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="16.7" cy="8.4" r="1.4" fill="currentColor" stroke="none"/><path d="m4 17 5.5-6 4.3 4.6 2.4-2.6L20 17"/></>)}
    {mode==="Lyrics"&&<QuoteBubbleShape active={active}/>}
    {mode==="MV"&&(active ? <path fill="currentColor" fillRule="evenodd" stroke="none" d="M5.7 4.4h12.6a3.7 3.7 0 0 1 3.7 3.7v7.8a3.7 3.7 0 0 1-3.7 3.7H5.7A3.7 3.7 0 0 1 2 15.9V8.1a3.7 3.7 0 0 1 3.7-3.7ZM10 8.4v7.2a.6.6 0 0 0 .9.5l5.8-3.6a.6.6 0 0 0 0-1l-5.8-3.6a.6.6 0 0 0-.9.5Z"/> : <><rect x="2.8" y="5.2" width="18.4" height="13.6" rx="3"/><path fill="currentColor" stroke="none" d="M10 8.4v7.2a.6.6 0 0 0 .9.5l5.8-3.6a.6.6 0 0 0 0-1l-5.8-3.6a.6.6 0 0 0-.9.5Z"/></>)}
    {mode==="Up Next"&&<><path d="M9 6h12M9 12h12M9 18h12"/><path fill="currentColor" stroke="none" d="M3 3.8 6.5 6 3 8.2Z"/><circle cx="4" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.3" fill="currentColor" stroke="none"/></>}
  </svg>;
}
export function StageViewSymbol({mode,active}: {mode:StageMode;active:boolean}) {
  return <StudioGlyph mode={mode} active={active} size={21}/>;
}
export function Star({selected,fill,...props}: Props&{selected?:boolean}) {
  const active=selected??Boolean(fill&&fill!=="none");
  return <Glyph data-vy-symbol="star" data-vy-selected={active} {...props}>
    <path className="vy-favorite-path" fill="currentColor" fillOpacity={active?1:0} strokeWidth={1.8} d={FAVORITE_STAR_PATH}/>
  </Glyph>;
}
// Cross-platform original glyphs, not an SF font or exported Apple vectors.
// Shared 32-unit optical grid, rounded corners, filled transport shapes,
// consistent secondary line weight. Mirror only the direction, not the weight.
type TransportName = "previous" | "next" | "play" | "pause";
export function TransportSymbol({name}: {name:TransportName;classic?:boolean}) {
  return <svg aria-hidden="true" focusable="false" data-vy-transport-glyph={name} viewBox="0 0 32 32" fill="currentColor">
    {name==="play" ? <path d="M6.8 5.9C6.8 4.1 8.6 3.1 10.2 4.1l17 10.2c1.5.9 1.5 2.5 0 3.4l-17 10.2c-1.6 1-3.4 0-3.4-1.8Z"/> :
    name==="pause"?<><rect x="6.3" y="4" width="7.6" height="24" rx="2.1"/><rect x="18.1" y="4" width="7.6" height="24" rx="2.1"/></>:
    <g transform={name==="previous"?"translate(32 0) scale(-1 1)":undefined}>
      <path d="M2.4 7.9c0-1.5 1.5-2.4 2.8-1.6l12.1 7.9c1.3.9 1.3 2.7 0 3.6L5.2 25.7c-1.3.8-2.8-.1-2.8-1.6Z"/>
      <path d="M16.6 7.9c0-1.5 1.5-2.4 2.8-1.6l12.1 7.9c1.3.9 1.3 2.7 0 3.6l-12.1 7.9c-1.3.8-2.8-.1-2.8-1.6Z" transform="translate(-.6 0)"/>
    </g>}
  </svg>;
}
function PlaybackLine({kind,size=24,...props}:Props&{kind:"shuffle"|"repeat"|"repeat1"}) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.85" strokeLinecap="round" strokeLinejoin="round" {...props}>
    {kind==="shuffle"?<>
      <path strokeWidth="2.85" d="M4.2 8.5h3.3c7.2 0 9.7 15 16.9 15h3.2m-4.6-4.1 4.7 4.1-4.7 4.1"/>
      <path strokeWidth="2.85" d="M4.2 23.5h3.3c2.1 0 3.9-1.5 5.5-3.7m5.8-8.1c1.7-2.1 3.4-3.2 5.6-3.2h3.2m-4.6-4.1 4.7 4.1-4.7 4.1"/>
    </>:<>
      <path d="M5 14V12a5.5 5.5 0 0 1 5.5-5.5H26.6M22.8 2.6l4.4 3.9-4.4 3.9M27 18v2a5.5 5.5 0 0 1-5.5 5.5H5.4m3.8 3.9-4.4-3.9 4.4-3.9"/>
      {kind==="repeat1"&&<path d="M14 14l2.3-1.6V20" strokeWidth="2.4"/>}
    </>}
  </svg>;
}
export function VyuneMark() { return <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22" fill="currentColor"><path d="M0 3h5.5L11 16 16.5 3H22l-9 17H9zM9 3h4l-2 8z"/></svg>; }
