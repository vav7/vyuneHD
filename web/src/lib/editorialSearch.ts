import type { SearchRow, Track, Card } from "./types";
import { choiceKey, searchRows } from "./searchRows";
export type EditorialChoice = {kind:"completion"; text:string; key:string}
  | {kind:"result"; row:SearchRow; title:string; subtitle:string; key:string};
const keyText=(s:string)=>s.normalize("NFKC").trim().toLocaleLowerCase();
export function resultItem(row:SearchRow):Track|Card{return row.kind==="browse"?row.item:row.track;}
export function editorialChoices(value:string,draft:string,items:string[]=[],rows:SearchRow[]=[],maxText=3):EditorialChoice[]{
  if(!draft||value.trim()!==draft)return [];
  const seen=new Set<string>(),text:EditorialChoice[]=[];
  for(const item of items){
    const key=keyText(item);if(!key||seen.has(key))continue;
    seen.add(key);text.push({kind:"completion",text:item,key:"completion:"+key});
    if(text.length===maxText)break;
  }
  const results=searchRows(rows).filter(row=>row.kind==="browse"||(!row.track.isVideo&&!(row.kind==="track"&&row.section))).slice(0,6);
  return [...text,...results.map(row=>{
    const item=resultItem(row);
    const type=row.kind==="browse"?row.item.kind[0]!.toUpperCase()+row.item.kind.slice(1):"Song";
    const credit=row.kind==="browse"?row.item.subtitle:row.track.artists.join(", ");
    return {kind:"result" as const,row,title:item.title,subtitle:type+(credit?" · "+credit:""),key:choiceKey(row)};
  })];
}
export const editorialTitle=(choice:EditorialChoice)=>choice.kind==="completion"?choice.text:choice.title;
