import {chromium} from "playwright";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
const out=process.env.VYUNE_ACCESS_ARTIFACTS || "/tmp/vy-access-visual"; await mkdir(out,{recursive:true});
const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch(req){const p=new URL(req.url).pathname;return new Response(Bun.file("dist"+(p==="/"||!p.includes(".")?"/index.html":p)));}});
const base=server.url.origin;
const browser=await chromium.launch({...(process.env.VYUNE_CHROMIUM ? {executablePath:process.env.VYUNE_CHROMIUM} : {channel:"chrome"}),args:["--no-sandbox","--disable-dev-shm-usage",...(process.env.VYUNE_GLASS_SWIFTSHADER?["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]:["--disable-gpu"])]});
try {
 const page=await browser.newPage({viewport:{width:Number(process.env.VYUNE_TEST_WIDTH||1440),height:Number(process.env.VYUNE_TEST_HEIGHT||900)},serviceWorkers:"block"});
 page.on("pageerror",err=>console.error("pageerror",err.message));page.setDefaultTimeout(process.env.VYUNE_GLASS_GPU?90000:15000);
 const tracks=["Rose Tide","Glass Shore","Aqua Film","Night Arcade","Amber Roads","Azure Lines"].map((title,i)=>({id:"demo-"+i,source:"yt",title,artists:["Studio Demo"],album:"Sample Collection",duration:120,thumb:base+"/art/"+i+".svg"}));
 await page.addInitScript(({tracks,index,opaque})=>{localStorage.setItem("vy-theme","dark");if(opaque)localStorage.setItem("vy-opaque","true");localStorage.setItem("vy-view","art");localStorage.setItem("vy-live-art","off");localStorage.setItem("vy-sound","off");localStorage.setItem("mc-player",JSON.stringify({queue:tracks,index,autoDj:false}));},{tracks,index:Number(process.env.VYUNE_DEMO_TRACK||0),opaque:!!process.env.VYUNE_FORCE_OPAQUE});
 function art(i){
 if(i===2)return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500">
 <defs>
 <linearGradient id="bg" x1=".10" y1="0" x2=".85" y2="1"><stop stop-color="#091832"/><stop offset=".45" stop-color="#254878"/><stop offset="1" stop-color="#121b3a"/></linearGradient>
 <radialGradient id="light"><stop stop-color="#ffa377"/><stop offset=".44" stop-color="#f26b5d"/><stop offset="1" stop-color="#7d204f"/></radialGradient>
 <linearGradient id="ribbon" x1="0" y1="1" x2="1" y2=".15"><stop stop-color="#ff845c"/><stop offset=".24" stop-color="#ef5d91"/><stop offset=".58" stop-color="#526cf2"/><stop offset="1" stop-color="#b2ecff"/></linearGradient>
 <linearGradient id="crest" x2="0" y2="1"><stop stop-color="#e6f8ff"/><stop offset=".22" stop-color="#73beeb"/><stop offset=".72" stop-color="#293d8b"/><stop offset="1" stop-color="#162244"/></linearGradient>
 </defs>
 <rect width="500" height="500" fill="url(#bg)"/>
 <circle cx="268" cy="221" r="142" fill="url(#light)"/>
 <path d="M-24 302 C76 113 215 383 365 197 Q435 123 525 169 L525 323 Q362 370 235 342 T-24 425Z" fill="url(#ribbon)"/>
 <path d="M-22 346 C110 269 237 432 346 238 Q401 139 515 233 L515 520 L-22 520Z" fill="url(#crest)"/>
 <path d="M-22 346 C110 269 237 432 346 238 Q401 139 515 233" fill="none" stroke="#e9faff" stroke-opacity=".43" stroke-width="1.8"/>
 <path d="M-8 389 C117 313 237 447 369 266 Q427 195 516 275" fill="none" stroke="#b8ecff" stroke-width=".6" opacity=".56"/>
 <g fill="#fff" font-family="sans-serif"><text x="31" y="47" font-size="9" letter-spacing="3">STUDIO EDITION 003</text><text x="31" y="459" font-size="25" font-weight="600" letter-spacing="4">AQUA FILM</text><text x="32" y="477" font-size="8" letter-spacing="2.5">A STUDY IN CHROMATIC LIGHT</text></g>
 </svg>`;
 const [a,b]=[["#cc2848","#6a1033"],["#3f9c9d","#71d0ce"],["#124f9b","#FF9965"],["#523068","#b0a0e0"],["#975217","#f6aa41"],["#14738c","#c5d7eb"]][i%6];return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient></defs><rect width="500" height="500" fill="url(#g)"/><circle cx="260" cy="220" r="124" fill="'+a+'"/><path d="M0 300Q250 120 500 350V500H0Z" fill="'+b+'"/><text x="42" y="442" fill="white" font-size="23" font-family="sans-serif">VYUNE · STUDIO '+(i+1)+'</text></svg>';}
 await page.route("**/*",route=>{let u=new URL(route.request().url());if(u.origin!==base)return route.abort();if(u.pathname.startsWith("/art/")||u.pathname==="/api/img")return route.fulfill({contentType:"image/svg+xml",body:art(Number(decodeURIComponent(u.href).match(/art\/(\d)/)?.[1]||0))});if(u.pathname==="/demo-motion.m3u8")return route.abort();if(u.pathname.startsWith("/api/"))return route.fulfill({json:u.pathname==="/api/home"?{global:{tracks},newReleases:tracks.map(t=>({...t,subtitle:t.artists[0]})),genres:{rows:[]}}:u.pathname==="/api/suggest"?{items:["rose tide","rose tide album","rose tide studio demo"],rows:[]}:u.pathname==="/api/lyrics"?{status:"ok",available:[{id:"lyricsplus",label:"LyricsPlus",sync:"line"},{id:"lrclib",label:"LRCLIB",sync:"plain"}],providers:[{id:"lyricsplus",label:"LyricsPlus",configured:true},{id:"lrclib",label:"LRCLIB",configured:true},{id:"lrc.red",label:"lrc.red",configured:true},{id:"betterlyrics-ttml",label:"Better Lyrics",configured:true},{id:"betterlyrics-qq",label:"Better Lyrics QQ",configured:true},{id:"betterlyrics-kugou",label:"Better Lyrics KuGou",configured:true},{id:"musixmatch",label:"Musixmatch",configured:false},{id:"lrcmux",label:"LRCMux",configured:true},{id:"soda",label:"Soda / Luna",configured:true},{id:"petitlyrics",label:"PetitLyrics",configured:true},{id:"megalobiz",label:"Megalobiz",configured:true},{id:"qq",label:"QQ Music",configured:true},{id:"unison",label:"Unison",configured:true},{id:"amll",label:"AMLL",configured:true},{id:"bini",label:"BiniLyrics",configured:true},{id:"netease",label:"NetEase",configured:true},{id:"kugou",label:"KuGou",configured:true},{id:"yt",label:"YouTube Music",configured:true}],primary:{providerId:u.searchParams.get("source")==="lrclib"?"lrclib":"lyricsplus",source:u.searchParams.get("source")==="lrclib"?"LRCLIB":"LyricsPlus",isWordSynced:false,isSynced:true,lines:["Light dissolves into the blue","A horizon made of silence","The colour drifts across the sky","Everything becomes still","The night opens into light","The world in softer colours"].map((text,i)=>({text:[{text,part:false,timestamp:i*1000,endtime:i*1000+1000}],background:false,backgroundText:[],oppositeTurn:false,timestamp:i*1000,endtime:i*1000+1000}))}}:u.pathname==="/api/mv/resolve"?{videoId:null,available:false}:u.pathname==="/api/artist"?{id:"UC-demo",name:"Studio Demo",topSongs:tracks,sections:[],similar:[],discography:[],description:"Synthetic artist layout fixture."}:u.pathname==="/api/apple-artist"?{wide:base+"/art/2.svg",wideMotion:base+"/demo-motion.m3u8"}:{} });return route.continue();});
 const desktop=page.viewportSize().width>=1000&&page.viewportSize().height>=600;
 const revealSelector=desktop?".salon-focus-tools":".stage-command-bar";
 const stageGlass=desktop?".salon-behavior":".stage-command-bar";
 await page.goto(base);
 await page.locator(".vy-feature").first().waitFor();
 if(desktop&&process.env.VYUNE_GLASS_GPU){
   await page.locator(".vy-player[data-glass-ready]").waitFor({timeout:90000});
   const rgba=await page.locator(".vy-player>canvas").evaluate(c=>[...c.getContext("2d").getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data]);
   assert.ok(rgba[3]>0,"desktop dock paints real optical glass");
   console.log("desktop glass dock",rgba);
 }
 await page.waitForTimeout(850);
 await page.screenshot({path:out+"/home.png"});
 const dock=await page.locator(".vy-player").boundingBox(); if (page.viewportSize().width>=1000) {assert.equal(dock.width,668); assert.equal(dock.height,56);} assert.equal(await page.locator('.mc-frame .ambient-field').count(),2); console.log("dock",dock);
 await page.getByRole("button",{name:"Open full screen player"}).hover();
 await page.waitForTimeout(300);
 assert.equal(await page.locator(".cover-preview").count(),0); console.log("No hover preview");
 await page.getByRole("button",{name:"Open full screen player"}).click();
 await page.locator(".vy-full").waitFor();await page.waitForTimeout(1350);
 if(process.env.VYUNE_GLASS_GPU){
   await page.locator(stageGlass+"[data-glass-ready]").waitFor({timeout:90000});
   const real=await page.locator(stageGlass+" > canvas").evaluate(canvas=>{
      const ctx=canvas.getContext("2d");const rgba=ctx.getImageData(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1).data;
      return {w:canvas.width,h:canvas.height,rgba:[...rgba]};
   });
   assert.ok(real.w>0&&real.h>0&&real.rgba[3]>0,"glass shader must paint an actual visible canvas");
   console.log("WebGL optical selector canvas:",real);
 }
 if(process.env.VYUNE_FORCE_OPAQUE){assert.equal(await page.locator(stageGlass+"[data-glass-ready]").count(),0);assert.equal(await page.locator(stageGlass+" > canvas").count(),0);console.log("Opaque accessibility mode omits renderer");}
 await page.locator(".studio-current-lyric > div").waitFor();
 assert.ok((await page.locator(".studio-current-lyric").textContent()).includes("Light dissolves"));
 assert.equal(await page.locator(".studio-current-lyric > div").count(),1);
 assert.equal(await page.locator(".vy-full .view-toggle").count(),0);
 assert.equal(await page.locator(".studio-corner-tools").count(),0);
 assert.equal(await page.locator(".stage-command-bar").count(),desktop?0:1);
 if(desktop) {
   assert.equal(await page.locator(".salon-view-tabs").count(),1);
   assert.equal(await page.locator(".salon-behavior button").count(),3);
   assert.equal(await page.locator(".vy-full .ambient[data-spatial=true]").count(),1);
   await page.waitForFunction(()=>document.querySelector(".vy-full .ambient-field:last-of-type")?.getAttribute("style")?.includes("data:image/png") || [...document.querySelectorAll(".vy-full .ambient-field")].some(el=>el.getAttribute("style")?.includes("data:image/png")));
 }
 const playGlyph=await page.locator(".vy-full .vy-play svg[data-vy-transport-glyph]").boundingBox();
 assert.ok(playGlyph.width>=36,"transport glyph retains full optical size");
 await page.screenshot({path:out+"/art.png"});
 const field=page.locator(".vy-full .ambient-field").last();
 const start=await field.evaluate(el=>getComputedStyle(el).transform);
 await page.waitForFunction(({start})=>{const field=[...document.querySelectorAll(".vy-full .ambient-field")].at(-1);return field&&getComputedStyle(field).transform!==start},{start},{timeout:15000});
 console.log("ambient compositor motion changed");
 if(page.viewportSize().width>=1000 && page.viewportSize().height>=620){
   const cover=await page.locator(".vy-full .vy-poster").boundingBox(), controls=await page.locator(".stage-controls").boundingBox();
   assert.ok(cover.x>=40&&Math.abs(cover.width-cover.height)<2&&cover.x+cover.width<controls.x&&cover.width>=400,"wide scene uses framed square artwork and an independent listening console");
   assert.equal(await page.locator(".salon-lyric-tools").count(),1);
 }

 assert.equal(await page.locator(".vy-full .vy-transport button").count(),desktop?3:5);
 assert.equal(await page.locator(".vy-full .vy-right").count(),0);
 assert.equal(await page.locator(".vy-full .studio-more").count(),1);
 const shuffle=page.locator(".vy-full").getByRole("button",{name:"Shuffle",exact:true});
 const priorShuffle=await shuffle.getAttribute("aria-pressed");await shuffle.click();assert.notEqual(await shuffle.getAttribute("aria-pressed"),priorShuffle);
 const favorite=page.locator(".vy-full").getByRole("button",{name:"Favorite",exact:true});
 const priorFavorite=await favorite.getAttribute("aria-pressed");await favorite.click();assert.notEqual(await favorite.getAttribute("aria-pressed"),priorFavorite);
 const repeat=page.locator(".vy-full").getByRole("button",{name:"Repeat",exact:true});const priorRepeat=await repeat.getAttribute("aria-pressed");await repeat.click();assert.notEqual(await repeat.getAttribute("aria-pressed"),priorRepeat);
 const volume=page.locator(".vy-full").getByRole("slider",{name:"Volume level"});const vol=await volume.inputValue();await volume.press("ArrowLeft");assert.notEqual(await volume.inputValue(),vol);
 await page.locator(".studio-more").click();
 await page.locator(".studio-options-popup").waitFor();
 assert.equal(await page.locator(".studio-options-popup").getByRole("button",{name:"Shuffle",exact:false}).count(),0);
 await page.getByText("Line motion",{exact:true}).waitFor();
 if(desktop&&process.env.VYUNE_GLASS_GPU) {
   await page.locator(".salon-menu[data-glass-ready]").waitFor({timeout:90000});
   assert.ok(await page.locator(".salon-menu").getByRole("button",{name:"Open album",exact:false}).isVisible());
 }
 await page.waitForTimeout(400);await page.screenshot({path:out+"/options.png"});
 await page.keyboard.press("Escape");await page.locator(".studio-options-popup").waitFor({state:"hidden"});
 await page.locator(".vy-full").getByRole("button",{name:"Lyrics",exact:true}).click();
 await page.locator('.vy-full[data-view="lyrics"]').waitFor();
 await page.locator(".studio-lyrics-body .vy-lyrics").waitFor();await page.waitForTimeout(600);
 assert.equal(await page.locator(revealSelector).isVisible(),false);
 assert.equal(await page.locator(".stage-transport-slot").isVisible(),false);
 assert.equal(await page.locator(".vy-full .vy-poster").isVisible(),true);
 if(page.viewportSize().width<=720) {
   const cover=await page.locator(".vy-full .vy-poster").boundingBox();
   assert.ok(cover.width<=100&&cover.x<40,"mobile artwork is compact and in the upper-left");
 }
 assert.equal(await page.locator(".studio-lyrics-head").count(),0);
 await page.mouse.move(1,1);await page.waitForTimeout(350);
 assert.equal(await page.locator(revealSelector).isVisible(),false);
 await page.screenshot({path:out+"/lyrics.png"});
 await page.getByRole("button",{name:"Show player controls"}).click();
 await page.locator(revealSelector).waitFor();
 await page.waitForTimeout(400);
 const hit=await page.locator(".vy-full .vy-play").evaluate(el=>{
   const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
 });
 assert.ok(hit,"revealed transport is above the lyrics and receives pointer input");
 await page.screenshot({path:out+"/lyrics-revealed.png"});
 await page.getByRole("button",{name:"Lyrics source",exact:true}).click();
 await page.locator(".studio-source-popup").waitFor();
 if(process.env.VYUNE_GLASS_GPU){
   await page.locator(".studio-source-popup[data-glass-ready]").waitFor({timeout:90000});
   // A ready lens may still be emerging from the anchor. Wait until
   // the actual destination's center is covered rather than sampling frame 1.
   await page.waitForFunction(()=>{
     const c=document.querySelector(".studio-source-popup > canvas");
     if(!c?.width||!c.height)return false;
     const p=c.parentElement.getBoundingClientRect(),r=c.getBoundingClientRect();
     const x=Math.floor((p.x+p.width/2-r.x)*c.width/r.width),y=Math.floor((p.y+p.height/2-r.y)*c.height/r.height);
     return x>=0&&y>=0&&x<c.width&&y<c.height&&c.getContext("2d").getImageData(x,y,1,1).data[3]>0;
   },null,{timeout:30000});
   const painted=await page.locator(".studio-source-popup > canvas").evaluate(canvas=>{
     const p=canvas.parentElement.getBoundingClientRect(),r=canvas.getBoundingClientRect();
     return [...canvas.getContext("2d").getImageData(Math.floor((p.x+p.width/2-r.x)*canvas.width/r.width),Math.floor((p.y+p.height/2-r.y)*canvas.height/r.height),1,1).data];
   });
   assert.ok(painted[3]>0,"growing optical menu painted canvas");console.log("optical popup pixel",painted);
 }
 const fixtureB=page.locator(".studio-source-popup").getByRole("menuitemradio",{name:/LRCLIB/});await fixtureB.waitFor();await page.waitForTimeout(400);const box=await page.locator(".studio-source-popup").boundingBox();assert.ok(box.width<=268&&box.x>=0&&box.x+box.width<=page.viewportSize().width+.5);await page.screenshot({path:out+"/source.png"});await fixtureB.click();
 await page.locator(".studio-source-popup").waitFor({state:"hidden"});
 await page.waitForFunction(()=>Array.from(document.querySelectorAll(".studio-source-chip,.crystal-active-provider")).some(e=>e.textContent.includes("LRCLIB")||e.getAttribute("title")?.includes("LRCLIB")));
 assert.ok((await page.locator(".studio-source-chip").boundingBox()).height<=46);
 await page.getByRole("button",{name:"Lyrics source",exact:true}).press("Enter");
 await page.locator(".studio-source-popup").waitFor();
 assert.equal(await page.locator(".studio-source-popup").getByRole("menuitemradio",{name:/LRCLIB/}).getAttribute("aria-checked"),"true");
 if(desktop)assert.equal(await page.locator(".studio-source-popup [role=menuitemradio]").count(),18);
 await page.keyboard.press("Escape"); await page.locator(".studio-source-popup").waitFor({state:"hidden"});
 await page.getByRole("button",{name:"Hide player controls"}).click();
 assert.equal(await page.locator(revealSelector).isVisible(),false);
 await page.getByRole("button",{name:"Show player controls"}).click();
 console.log("Direct shuffle, favorite, repeat, volume, and lyric source selection passed");
 await page.getByRole("button",{name:"Up Next",exact:true}).click();
 await page.locator('.vy-full[data-view="queue"]').waitFor();
 assert.equal(await page.getByRole("button",{name:"Up Next",exact:true}).getAttribute("aria-pressed"),"true");
 await page.waitForTimeout(700);assert.equal(await page.locator('.studio-queue-panel button[aria-label="Move up"]:visible').count(),0);
 if(desktop){
   const rows=page.locator(".studio-queue-panel .track-row");
   const current=await page.locator(".studio-queue-panel [aria-current=true] .vy-info strong").textContent();
   const original=await rows.nth(0).locator(".vy-info strong").textContent();
   const grip=await rows.nth(0).locator(".queue-grab").boundingBox(),destination=await rows.nth(3).boundingBox();
   await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await page.mouse.down();await page.waitForTimeout(220);
   await page.mouse.move(grip.x+grip.width/2,destination.y+destination.height/2,{steps:8});
   await page.screenshot({path:out+"/queue-drag.png"});await page.mouse.up();
   await page.waitForFunction(({original})=>document.querySelector('.studio-queue-panel [data-queue-index="3"] .vy-info strong')?.textContent===original,{original});
   assert.equal(await page.locator(".studio-queue-panel [aria-current=true] .vy-info strong").textContent(),current);
   await rows.nth(3).locator(".queue-grab").press("ArrowUp");
   await page.waitForFunction(({original})=>document.querySelector('.studio-queue-panel [data-queue-index="2"] .vy-info strong')?.textContent===original,{original});
   assert.equal(await page.locator(".studio-queue-panel [aria-current=true] .vy-info strong").textContent(),current);
   console.log("pointer drag and keyboard move preserve current track");
 }
 await page.screenshot({path:out+"/queue.png"});
 await page.getByRole("button",{name:"Edit",exact:true}).click();
 assert.ok(await page.locator('.studio-queue-panel button[aria-label="Move up"]:visible').count()>0);
 await page.getByRole("button",{name:"Done",exact:true}).click();
 assert.equal(await page.locator('.studio-queue-panel button[aria-label="Move up"]:visible').count(),0);
 await page.getByRole("button",{name:"Art",exact:true}).click();
 await page.locator('.vy-full[data-view="art"]').waitFor();await page.waitForTimeout(700);

 console.log("stage art",await page.locator(".vy-full .vy-poster").boundingBox(),"stage control",await page.locator(".stage-controls").boundingBox());
 await page.getByRole("button",{name:"MV",exact:true}).click(); await page.waitForTimeout(700);
 console.log("MV status",await page.locator(".film-status").textContent());
 await page.getByRole("button",{name:"Minimize player"}).click();await page.waitForTimeout(450);
 if(desktop){
   await page.getByRole("button",{name:"Settings",exact:true}).click();await page.locator(".vy-dialog").waitFor();
   const autoplay=page.getByRole("switch",{name:"Auto DJ",exact:true});if(await autoplay.getAttribute("aria-checked")==="false")await autoplay.click();
   await page.waitForTimeout(350);await page.screenshot({path:out+"/settings.png"});
   await page.getByRole("button",{name:"Done",exact:true}).click();
 }
} finally {await browser.close();server.stop();}
