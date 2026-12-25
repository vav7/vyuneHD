import { test,expect } from "bun:test";
import { editorialChoices } from "../web/src/lib/editorialSearch";
import { limitGenrePreview,genreTone } from "../web/src/lib/genrePreviews";
import type { SearchRow } from "../web/src/lib/types";
const track=(id:string,title:string,isVideo=false):SearchRow=>({kind:"track",track:{id,source:"yt",title,artists:["Studio Fixture"],duration:90,isVideo}});
test("native completions first, then up to six unique metadata records; stale prefixes ignored",()=>{
  const first=track("1","Fixture"),second=track("2","Fixture"),video=track("3","Fixture video",true);
  const choices=editorialChoices("fi","fi",["fixture", "FIXTURE","fixture album","fixture remix","extra"],[first,first,second,video]);
  expect(choices.map(x=>x.kind)).toEqual(["completion","completion","completion","result","result"]);
  expect(choices[3]?.key).not.toBe(choices[4]?.key);
  expect(editorialChoices("new","fi",["fixture"],[first])).toEqual([]);
});
test("visible genre artwork queue caps concurrency at two and preserves order within each request",async()=>{
 const signal=new AbortController().signal;let inflight=0,peak=0;
 const results=await Promise.all(Array.from({length:6},(_,i)=>limitGenrePreview(async()=>{
   inflight++;peak=Math.max(peak,inflight);await new Promise(r=>setTimeout(r,10));inflight--;return i;
 },signal)));
 expect(results).toEqual([0,1,2,3,4,5]);expect(peak).toBe(2);
 expect(genreTone("Rock")).not.toBe(genreTone("Pop"));
});
