import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { playerStore as p } from "@/store/player";
import type { Track } from "@/lib/types";

/** A hold/drag handle commits exactly once at drop; no store mutations while
 * dragging. Capturing on the scroll container keeps the gesture alive when
 * a virtualized row scrolls out of view. */
export function useQueueReorder(enabled:boolean) {
  const [active,setActive]=useState<{from:number;to:number}|null>(null);
  const [announcement,setAnnouncement]=useState("");
  const cleanup=useRef<()=>void>(()=>{});
  useEffect(()=>()=>cleanup.current(),[]);
  function begin(event:PointerEvent<HTMLButtonElement>,from:number) {
    if(!enabled||event.button!==0)return;
    const list=event.currentTarget.closest<HTMLElement>(".vy-list");
    const track=p.queue[from];if(!list||!track)return;
    cleanup.current();
    event.preventDefault();event.stopPropagation();event.currentTarget.focus({preventScroll:true});
    const pointer=event.pointerId, snapshot=p.queue;
    let started=false,to=from,y=event.clientY,x=event.clientX,frame=0;
    const initialX=x, initialY=y;
    const announce=(t:Track,i:number)=>setAnnouncement(t.title+" moved to position "+(i+1));
    const activate=()=>{if(started)return;started=true;setActive({from,to});setAnnouncement("Moving "+track.title)};
    const targetAt=()=>{
      const rect=list.getBoundingClientRect();
      const hover=document.elementFromPoint(Math.min(rect.right-2,Math.max(rect.left+2,x)),Math.min(rect.bottom-2,Math.max(rect.top+2,y)))?.closest<HTMLElement>("[data-queue-index]");
      const index=hover&&list.contains(hover)?Number(hover.dataset.queueIndex):to;
      if(Number.isInteger(index)&&index>=0&&index<p.queue.length&&index!==to){to=index;setActive({from,to});}
    };
    const tick=()=>{
      if(started){
        const rect=list.getBoundingClientRect(), edge=46;
        const delta=y<rect.top+edge?-Math.min(12,(rect.top+edge-y)/4):y>rect.bottom-edge?Math.min(12,(y-(rect.bottom-edge))/4):0;
        if(delta){list.scrollTop+=delta;targetAt();}
      }
      frame=requestAnimationFrame(tick);
    };
    const hold=window.setTimeout(activate,160);
    const move=(e:globalThis.PointerEvent)=>{
      if(e.pointerId!==pointer)return;
      x=e.clientX;y=e.clientY;
      if(!started&&Math.hypot(x-initialX,y-initialY)>6)activate();
      if(started){e.preventDefault();targetAt();}
    };
    const finish=(commit:boolean)=>{
      clearTimeout(hold);cancelAnimationFrame(frame);
      window.removeEventListener("pointermove",move,true);window.removeEventListener("pointerup",up,true);window.removeEventListener("pointercancel",cancel,true);
      window.removeEventListener("keydown",key,true);window.removeEventListener("blur",blur);
      if(list.hasPointerCapture(pointer))try{list.releasePointerCapture(pointer);}catch{}
      if(commit&&started&&to!==from&&p.queue===snapshot){p.moveInQueue(from,to);announce(track,to);}
      else if(commit&&started&&p.queue!==snapshot)setAnnouncement("Queue changed; move cancelled");
      setActive(null);cleanup.current=()=>{};
    };
    const up=(e:globalThis.PointerEvent)=>{if(e.pointerId===pointer){if(started)e.preventDefault();finish(true);}};
    const cancel=(e:globalThis.PointerEvent)=>{if(e.pointerId===pointer)finish(false);};
    const key=(e:globalThis.KeyboardEvent)=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finish(false);}};
    const blur=()=>finish(false);
    cleanup.current=()=>finish(false);
    try{list.setPointerCapture(pointer);}catch{}
    window.addEventListener("pointermove",move,{capture:true,passive:false});window.addEventListener("pointerup",up,true);
    window.addEventListener("pointercancel",cancel,true);window.addEventListener("keydown",key,true);window.addEventListener("blur",blur);
    frame=requestAnimationFrame(tick);
  }
  function keyboard(event:KeyboardEvent<HTMLButtonElement>,from:number){
    if(!enabled||!["ArrowUp","ArrowDown","Home","End"].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    const to=event.key==="Home"?0:event.key==="End"?p.queue.length-1:from+(event.key==="ArrowUp"?-1:1);
    if(to<0||to>=p.queue.length||to===from)return;
    const list=event.currentTarget.closest<HTMLElement>(".vy-list");
    const t=p.queue[from];p.moveInQueue(from,to);
    setAnnouncement(t.title+" moved to position "+(to+1));
    requestAnimationFrame(()=>{
      const handle=list?.querySelector<HTMLButtonElement>('[data-queue-index="'+to+'"] .queue-grab');
      if(handle){handle.focus({preventScroll:true});handle.scrollIntoView({block:"nearest"});}
    });
  }
  return {active,announcement,begin,keyboard};
}
