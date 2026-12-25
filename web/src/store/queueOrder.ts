/** Stable queue moves independent of the player's audio engine. */
export function remapIndex(index:number,from:number,to:number){
  if(index===from)return to;
  if(from<to&&index>from&&index<=to)return index-1;
  if(from>to&&index>=to&&index<from)return index+1;
  return index;
}
export function reorderQueue<T>(queue:readonly T[],index:number,autoStart:number|null,from:number,to:number){
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=queue.length||to>=queue.length||from===to)return null;
  const next=[...queue];const [item]=next.splice(from,1);next.splice(to,0,item!);
  let boundary=autoStart;
  if(boundary!==null){
    if(from<boundary&&to>=boundary)boundary--;
    else if(from>=boundary&&to<boundary)boundary++;
    boundary=Math.min(next.length,Math.max(0,boundary));
  }
  return {queue:next,index:remapIndex(index,from,to),autoStart:boundary};
}
