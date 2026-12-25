// Lazy editorial thumbnails use the existing genre playlist metadata.
// Only two lookups can run at once, and abandoned queued requests are skipped.
let active=0;const pending:Array<()=>void>=[];
function drain(){while(active<2&&pending.length)pending.shift()!();}
export function limitGenrePreview<T>(task:()=>Promise<T>,signal:AbortSignal):Promise<T>{
  return new Promise((resolve,reject)=>{
    pending.push(()=>{
      if(signal.aborted){reject(new DOMException("Aborted","AbortError"));return;}
      active++;
      Promise.resolve().then(task).then(resolve,reject).finally(()=>{active--;drain();});
    });
    drain();
  });
}
export function genreTone(label:string):string {
  const s=label.toLowerCase();
  if(/latin|pop|k-pop|j-pop|bollywood|hip.hop/.test(s))return "#d93686";
  if(/rock|punk|alternative/.test(s))return "#dd5836";
  if(/metal|workout|party/.test(s))return "#cb3539";
  if(/jazz|blues|soul|r&b|classical|soundtrack/.test(s))return "#b87917";
  const colors=["#ad7420","#315e79","#b34e45","#4d7466","#75528b","#c94a77"];
  const n=Array.from(s).reduce((sum,ch)=>(sum*31+ch.charCodeAt(0))%colors.length,0);
  return colors[n]!;
}
