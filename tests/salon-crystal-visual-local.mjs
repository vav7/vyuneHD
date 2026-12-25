import {chromium} from "playwright";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
const out=process.env.VYUNE_ACCESS_ARTIFACTS || "/tmp/vy-access-visual"; await mkdir(out,{recursive:true});
const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch(req){const p=new URL(req.url).pathname;return new Response(Bun.file("dist"+(p==="/"||!p.includes(".")?"/index.html":p)));}});
const base=server.url.origin;
const browser=await chromium.launch({...(process.env.VYUNE_CHROMIUM ? {executablePath:process.env.VYUNE_CHROMIUM} : {channel:"chrome"}),args:["--no-sandbox","--disable-dev-shm-usage",...((process.env.VYUNE_PRISM_OPTICAL_ONLY||process.env.VYUNE_DOCK_CHROMA||process.env.VYUNE_MESH_STAGE)?[]:["--disable-webgl"]),...(process.env.VYUNE_GLASS_SWIFTSHADER?["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]:["--disable-gpu"])]});
try {
 const page=await browser.newPage({viewport:{width:Number(process.env.VYUNE_TEST_WIDTH||1440),height:Number(process.env.VYUNE_TEST_HEIGHT||900)},serviceWorkers:"block"});
 page.on("pageerror",err=>console.error("pageerror",err.message));page.setDefaultTimeout(60000);
 const tracks=["Rose Tide","Glass Shore","Aqua Film","Night Arcade","Amber Roads",process.env.VYUNE_REFERENCE_ART?"Reference Artwork":"Azure Lines"].map((title,i)=>({id:"demo-"+i,source:"yt",title,artists:["Studio Demo"],album:"Sample Collection",duration:120,thumb:base+"/art/"+i+".svg"}));
 await page.addInitScript(({tracks,index,opaque})=>{localStorage.setItem("vy-theme","dark");if(opaque)localStorage.setItem("vy-opaque","true");localStorage.setItem("vy-view","art");localStorage.setItem("vy-live-art","off");localStorage.setItem("vy-sound","off");localStorage.setItem("mc-player",JSON.stringify({queue:index<0?[]:tracks,index:index<0?0:index,autoDj:false}));},{tracks,index:Number(process.env.VYUNE_DEMO_TRACK||0),opaque:!!process.env.VYUNE_FORCE_OPAQUE});
 // Optional private image fixture; no reference bytes are checked into source.
 const reference=process.env.VYUNE_REFERENCE_ART?Buffer.from(await Bun.file(process.env.VYUNE_REFERENCE_ART).arrayBuffer()).toString("base64"):null;
 function art(i){
 if(i===5&&reference)return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 160 922 730"><image width="922" height="2048" href="data:image/png;base64,${reference}"/></svg>`;

 if(i===5)return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500">
 <defs><linearGradient id="sky" x2=".28" y2="1"><stop stop-color="#101a32"/><stop offset=".56" stop-color="#8babbc"/><stop offset="1" stop-color="#243c51"/></linearGradient>
 <linearGradient id="water" x2=".15" y2="1"><stop stop-color="#9bbcc7"/><stop offset=".3" stop-color="#3d6b83"/><stop offset="1" stop-color="#0d2035"/></linearGradient>
 <radialGradient id="light"><stop stop-color="#d6e5e7"/><stop offset=".6" stop-color="#97b7c3"/><stop offset="1" stop-color="#537086" stop-opacity="0"/></radialGradient></defs>
 <rect width="500" height="500" fill="url(#sky)"/>
 <circle cx="344" cy="171" r="164" fill="url(#light)"/><circle cx="345" cy="169" r="49" fill="#d1e1e1"/>
 <path d="M0 268 92 186 188 252 256 190 340 270 433 218 500 260V500H0Z" fill="#314f65"/>
 <path d="M0 280 116 235 223 283 331 247 500 291V500H0Z" fill="#122d43"/>
 <path d="M0 305Q250 289 500 305V500H0Z" fill="url(#water)"/>
 <g stroke="#bed0d5" stroke-linecap="round" opacity=".38"><path d="M290 323h108m-89 16h80m-138 19h154m-107 26h113m-80 24h54m-121 22h95"/></g>
 <path d="M80 300V211l11-12 11 12v89h-22Zm-29 0v-70l7-12 7 12v70h-14ZM0 313l174-11v11L0 345Z" fill="#091d30"/>
 <text x="32" y="50" fill="#d5e9f0" font-family="sans-serif" font-size="11" letter-spacing="5">VYUNE STUDIO / 006</text>
 <text x="32" y="399" fill="#db5250" font-family="sans-serif" font-size="43" font-weight="700" letter-spacing="2">AZURE</text>
 <text x="32" y="440" fill="#ebf2f3" font-family="sans-serif" font-size="32" font-weight="600" letter-spacing="5">LINES</text>
 <text x="34" y="464" fill="#c0d6df" font-family="sans-serif" font-size="9" letter-spacing="3">A NIGHT STUDY</text></svg>`;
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
 await page.route("**/*",route=>{let u=new URL(route.request().url());if(u.origin!==base)return route.abort();if(u.pathname.startsWith("/art/")||u.pathname==="/api/img")return route.fulfill({contentType:"image/svg+xml",body:art(Number(decodeURIComponent(u.href).match(/art\/(\d)/)?.[1]||0))});if(u.pathname==="/demo-motion.m3u8")return route.abort();if(u.pathname.startsWith("/api/"))return route.fulfill({json:u.pathname==="/api/home"?{global:{tracks},newReleases:tracks.map(t=>({...t,subtitle:t.artists[0]})),genres:{rows:[]}}:u.pathname==="/api/genres"?{categories:["Latin","Pop","K-Pop","J-Pop","Rock","Alternative","Hard Rock","Punk","Metal","Indie","Soundtracks","Classical","Hip-Hop","Jazz","R&B","Electronic"].map((label,i)=>({label,params:"demo-genre-"+i}))}:u.pathname==="/api/charts"?{items:[],tracks}:u.pathname==="/api/genres/playlists"?{items:[{id:"genre-playlist",kind:"playlist",title:"Studio Genre Mix",thumb:base+"/art/"+(Number(u.searchParams.get("params")?.split("-").at(-1)||0)%6)+".svg"}],sections:[]}:u.pathname==="/api/search/typeahead"||u.pathname==="/api/search/page"?{query:u.searchParams.get("q"),filter:u.searchParams.get("filter")||"all",continuation:null,rows:tracks.map((t,i)=>({kind:"track",track:{...t,title:["Rose Tide","Rose Tide (Studio Mix)","Rose Tide: First Light","Rose Tide (Acoustic Demo)","Rose Tide / Reprise","Rose Tide: Horizon"][i]}}))}:u.pathname==="/api/track"?tracks.find(t=>t.id===u.searchParams.get("id"))||tracks[0]:u.pathname==="/api/suggest"?{items:["rose tide","rose tide album","rose tide studio demo"],rows:[]}:u.pathname==="/api/lyrics"&&u.searchParams.get("source")==="lrc.red"?{status:"none",reason:"source",source:"lrc.red"}:u.pathname==="/api/lyrics"?{status:"ok",available:[{id:"lyricsplus",label:"LyricsPlus",sync:"line"},{id:"lrclib",label:"LRCLIB",sync:"plain"}],providers:[{id:"lyricsplus",label:"LyricsPlus",configured:true},{id:"lrclib",label:"LRCLIB",configured:true},{id:"lrc.red",label:"lrc.red",configured:true},{id:"betterlyrics-ttml",label:"Better Lyrics",configured:true},{id:"betterlyrics-qq",label:"Better Lyrics QQ",configured:true},{id:"betterlyrics-kugou",label:"Better Lyrics KuGou",configured:true},{id:"musixmatch",label:"Musixmatch",configured:false},{id:"lrcmux",label:"LRCMux",configured:true},{id:"soda",label:"Soda / Luna",configured:true},{id:"petitlyrics",label:"PetitLyrics",configured:true},{id:"megalobiz",label:"Megalobiz",configured:true},{id:"qq",label:"QQ Music",configured:true},{id:"unison",label:"Unison",configured:true},{id:"amll",label:"AMLL",configured:true},{id:"bini",label:"BiniLyrics",configured:true},{id:"netease",label:"NetEase",configured:true},{id:"kugou",label:"KuGou",configured:true},{id:"yt",label:"YouTube Music",configured:true}],primary:{providerId:u.searchParams.get("source")==="lrclib"?"lrclib":"lyricsplus",source:u.searchParams.get("source")==="lrclib"?"LRCLIB":"LyricsPlus",isWordSynced:false,isSynced:true,lines:["Light dissolves into the blue","A horizon made of silence","The colour drifts across the sky","Everything becomes still","The night opens into light","The world in softer colours"].map((text,i)=>({text:[{text,part:false,timestamp:i*1000,endtime:i*1000+1000}],background:false,backgroundText:[],oppositeTurn:false,timestamp:i*1000,endtime:i*1000+1000}))}}:u.pathname==="/api/mv/resolve"?{videoId:null,available:false}:u.pathname==="/api/artist"?{id:"UC-demo",name:"Studio Demo",topSongs:tracks,sections:[],similar:[],discography:[],description:"Synthetic artist layout fixture."}:u.pathname==="/api/apple-artist"?{wide:base+"/art/2.svg",wideMotion:base+"/demo-motion.m3u8"}:{} });return route.continue();});

 // This is the real local app, with only synthetic art/metadata/lines.
 // A software GPU is unnecessary to verify native-compositor glass.
 await page.emulateMedia({reducedMotion:"reduce"});
 await page.goto(base);
 await page.locator(".vy-feature").first().waitFor();
 await page.waitForTimeout(1000);
 if(process.env.VYUNE_SPOTLIGHT){
   const feature=page.locator(".vy-scene").first();
   const play=feature.getByRole("button",{name:"Play Rose Tide",exact:true});
   for(const [width,height] of [[1440,900],[1024,768],[768,1024],[390,844],[320,680]]){
     await page.setViewportSize({width,height});
     // Allow matchMedia listeners and React to settle after crossing the phone breakpoint.
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     await play.focus();
     const bounds=await feature.evaluate(el=>{
       const box=selector=>el.querySelector(selector).getBoundingClientRect();
       const card=el.getBoundingClientRect(), credit=box(".feature-credit"), icon=box(".vy-feature-play");
       return {
         fits:card.left>=0 && card.right<=innerWidth && icon.bottom<=card.bottom,
         separated:box(".vy-eyebrow").bottom<=credit.top && credit.bottom<=icon.top,
         focus:getComputedStyle(document.activeElement).outlineStyle,
       };
     });
     assert.ok(bounds.fits && bounds.separated, "Spotlight geometry at "+width+": "+JSON.stringify(bounds));
     assert.notEqual(bounds.focus,"none");
     await page.screenshot({path:out+"/home-"+width+".png"});
   }
   await feature.getByRole("link",{name:"Rose Tide",exact:true}).click();
   await page.waitForURL(url=>url.pathname!=="/");
   console.log("Spotlight layout, keyboard focus and title link verified");
 }else if(process.env.VYUNE_DOCK_CHROMA){
   assert.equal(await page.locator(".vy-player").getAttribute("data-dock-idle"),"true");
   assert.equal(await page.locator(".vy-player .vy-time").count(),0);
   assert.equal(await page.locator(".vy-player .dock-idle-mark").count(),1);
   assert.equal(await page.locator(".vy-player .vy-right button").count(),2);
   await page.getByRole("link",{name:"Search",exact:true}).click();
   await page.waitForFunction(()=>document.querySelectorAll(".editorial-genre").length>=8);
   const b=await page.locator(".vy-player").boundingBox();
   const clip={x:b.x-12,y:b.y-100,width:b.width+24,height:Math.min(175,page.viewportSize().height-b.y+100)};
   // Synthetic fixture colours behind the actual dock; never tint the dock.
   await page.addStyleTag({content:".editorial-genre{background:#00a42b!important}.editorial-genre-art{display:none}.editorial-genre:after{display:none}"});
   await page.waitForTimeout(900);
   await page.locator(".vy-player[data-glass-ready]").waitFor();
   await page.screenshot({path:out+"/dock-green-idle.png",clip});
   await page.addStyleTag({content:".editorial-genre{background:#cc204e!important}"});
   await page.locator(".vy-player").evaluate(el=>el.dispatchEvent(new Event("glass-backdrop-refresh")));
   await page.waitForTimeout(900);
   await page.screenshot({path:out+"/dock-red-idle.png",clip});
   // A multi-hued scene in real catalog tiles: gap/shadow and bright artwork
   // remain spatially distinct. These colors belong to the tiles, not the dock.
   await page.addStyleTag({content:".editorial-genre:nth-child(4n+1){background:linear-gradient(100deg,#202020,#b6b6b6)!important}.editorial-genre:nth-child(4n+2){background:linear-gradient(110deg,#bf2929,#ffcf8c)!important}.editorial-genre:nth-child(4n+3){background:linear-gradient(100deg,#131f37,#a3c7dc)!important}.editorial-genre:nth-child(4n+4){background:linear-gradient(110deg,#433107,#04b33a)!important}"});
   // Explicitly refresh sampled lenses, equivalent to scroll/layout change.
   await page.locator(".vy-player").evaluate(el=>el.dispatchEvent(new Event("glass-backdrop-refresh")));
   await page.waitForTimeout(900);
   await page.screenshot({path:out+"/dock-mesh-idle.png",clip});
   console.log("Idle state, continuous glass, same material over green, red and mixed fixtures verified");
 }else if(process.env.VYUNE_CINEMATIC_MOTION_ONLY){
   await page.getByRole("button",{name:"Open full screen player"}).click();
   await page.locator('.vy-full[data-view="art"]').waitFor();
   const field=page.locator(".vy-full .ambient-field").last();
   await page.waitForFunction(()=>[...document.querySelectorAll(".vy-full .ambient-field")].some(e=>e.style.background.includes("data:image/png")));
   const hidden=await page.locator(".vy-full").evaluate(stage=>Array.from(stage.children).filter(e=>!e.classList.contains("stage-backdrop")).map((e)=>{const old=e.getAttribute("style");e.style.setProperty("opacity","0","important");return old;}));
   await page.screenshot({path:out+"/cinematic-field-only.png"});
   await page.locator(".vy-full").evaluate((stage,old)=>Array.from(stage.children).filter(e=>!e.classList.contains("stage-backdrop")).forEach((e,i)=>{if(old[i]==null)e.removeAttribute("style");else e.setAttribute("style",old[i]);}),hidden);
   await page.emulateMedia({reducedMotion:"no-preference"});
   const transforms=await field.evaluate(e=>{
     const a=e.getAnimations().find(a=>a.animationName==="salon-crystal-drift");
     if(!a)return {name:getComputedStyle(e).animationName,active:e.parentElement?.getAttribute("data-active"),first:"",second:""};
     a.pause();a.currentTime=0;const first=getComputedStyle(e).transform;
     a.currentTime=11000;const second=getComputedStyle(e).transform;a.play();
     return {name:a.animationName,active:e.parentElement?.getAttribute("data-active"),first,second};
   });
   console.log("Compositor keyframes",transforms);
   assert.equal(transforms.name,"salon-crystal-drift");
   assert.notEqual(transforms.first,transforms.second);
   await page.emulateMedia({reducedMotion:"reduce"});
   await page.waitForFunction(()=>Array.from(document.querySelectorAll(".vy-full .ambient-field")).every(e=>getComputedStyle(e).animationName==="none"),undefined,{timeout:10000});
   console.log("Crystal scene drift and reduced-motion reset verified");
 }else if(process.env.VYUNE_MESH_STAGE){
   await page.getByRole("button",{name:"Open full screen player"}).click();
   await page.locator('.vy-full[data-view="art"]').waitFor();
   await page.waitForFunction(()=>document.querySelector(".crystal-active-provider")?.textContent==="LyricsPlus");
   for(const sel of [".salon-view-tabs",".salon-behavior",".prism-lyrics-capsule",".salon-more"]){
     const host=page.locator(sel).first();
     await host.locator(":scope > canvas").waitFor({state:"attached"});
     await host.evaluate(el=>{if(!el.hasAttribute("data-glass-ready"))return new Promise((resolve,reject)=>{const o=new MutationObserver(()=>{if(el.hasAttribute("data-glass-ready")){o.disconnect();clearTimeout(t);resolve(true)}});o.observe(el,{attributes:true});const t=setTimeout(()=>{o.disconnect();reject(Error("lens not ready"))},20000)})});
     await page.waitForFunction(sel=>{const host=document.querySelector(sel);return host?.hasAttribute("data-glass-ready")&&getComputedStyle(host.querySelector("canvas")).opacity==="1"},sel,{timeout:20000});
     const material=await host.evaluate(el=>({blur:getComputedStyle(el).backdropFilter,canvas:getComputedStyle(el.querySelector("canvas")).opacity}));
     assert.match(material.blur,/blur\(17px\)/);assert.equal(material.canvas,"1");
     console.log(sel,material);
   }
   await page.screenshot({path:out+"/mesh-stage.png",timeout:45000});
   if(process.env.VYUNE_CINEMATIC_MOTION){
     const hidden=await page.locator(".vy-full").evaluate(stage=>Array.from(stage.children).filter(e=>!e.classList.contains("stage-backdrop")).map((e)=>{const old=e.getAttribute("style");e.style.setProperty("opacity","0","important");return old;}));
     await page.screenshot({path:out+"/cinematic-field-only.png",timeout:45000});
     await page.locator(".vy-full").evaluate((stage,old)=>Array.from(stage.children).filter(e=>!e.classList.contains("stage-backdrop")).forEach((e,i)=>{if(old[i]==null)e.removeAttribute("style");else e.setAttribute("style",old[i]);}),hidden);
   }
   const field=page.locator(".vy-full .ambient-field").last();
   const fieldStyle=await field.evaluate(el=>({filter:getComputedStyle(el).filter,top:getComputedStyle(el).top,background:el.style.background}));
   assert.equal(fieldStyle.filter,"none");
   assert.match(fieldStyle.background,/data:image\/png/);
   assert.ok(parseFloat(fieldStyle.top)<-190,"original -24% Crystal overscan");
   const poster=page.locator(".vy-full .vy-poster");
   assert.match(await poster.evaluate(el=>getComputedStyle(el).maskImage),/data:image\/png/);
   assert.ok((await poster.boundingBox()).width>=600);
   const lyrics=page.locator(".vy-full .salon-lyric-toggle"),lb=await lyrics.boundingBox();
   assert.equal(await lyrics.locator("[data-vy-lyrics-symbol]").getAttribute("data-vy-lyrics-symbol"),"outline");
   await page.screenshot({path:out+"/lyrics-quote-outline.png",clip:{x:lb.x-6,y:lb.y-6,width:108,height:lb.height+30}});
   const favorite=page.locator(".vy-full .studio-favorite");
   const fb=await favorite.boundingBox(),vb=await favorite.locator("svg").boundingBox();
   assert.equal(vb.width,26);
   const clipStar={x:fb.x-12,y:fb.y-10,width:112,height:fb.height+20};
   await page.screenshot({path:out+"/mesh-star-outline.png",clip:clipStar});
   await favorite.click();
   assert.equal(await favorite.getAttribute("aria-pressed"),"true");
   await page.screenshot({path:out+"/mesh-star-filled.png",clip:clipStar});
   await favorite.click();
   await page.locator(".vy-full .salon-more").click();
   const menu=page.locator(".salon-menu[data-vy-material=stage-menu]");
   await menu.waitFor();await page.locator(".salon-menu[data-glass-ready]").waitFor({timeout:25000});
   assert.match(await menu.evaluate(el=>getComputedStyle(el).backdropFilter),/blur\(30px\)/);
   await page.screenshot({path:out+"/mesh-menu.png",timeout:45000});
   await page.keyboard.press("Escape");await menu.waitFor({state:"hidden"});
   await page.getByRole("button",{name:"Lyrics source",exact:true}).click();
   await page.locator(".salon-corner-provider[data-glass-ready]").waitFor({timeout:25000});
   await page.screenshot({path:out+"/mesh-provider.png",timeout:45000});
   await page.keyboard.press("Escape");
   await lyrics.click();
   await page.locator('.vy-full[data-view="lyrics"]').waitFor();
   await page.getByRole("button",{name:"Show player controls"}).waitFor();await page.waitForTimeout(400);await page.getByRole("button",{name:"Show player controls"}).click();
   await lyrics.waitFor({state:"visible"});
   assert.equal(await lyrics.locator("[data-vy-lyrics-symbol]").getAttribute("data-vy-lyrics-symbol"),"filled");
   await page.screenshot({path:out+"/lyrics-focus.png",timeout:45000});
   console.log("Actual fullscreen stage, radial feather, quote glyph states, menu and source checked");
 }else if(process.env.VYUNE_PRISM_OPTICAL_ONLY){
   const readLens=async(selector)=>{
     await page.locator(selector+"[data-glass-ready]").waitFor({timeout:40000});
     return page.locator(selector+">canvas").evaluate(c=>{
       const r=c.getBoundingClientRect(),h=c.parentElement.getBoundingClientRect(),ctx=c.getContext("2d");
       const sample=(x,y)=>[...ctx.getImageData(Math.min(c.width-1,Math.max(0,Math.round((x-r.x)*c.width/r.width))),Math.min(c.height-1,Math.max(0,Math.round((y-r.y)*c.height/r.height))),1,1).data];
       return {width:c.width,height:c.height,center:sample(h.x+h.width/2,h.y+h.height/2),rim:sample(h.x+h.width/2,h.y+3)};
     });
   };
   const assertConcentrated=r=>{assert.ok(r.width>0&&r.height>0&&r.center[3]>20&&r.center[3]<180&&r.rim[3]>r.center[3]+25,JSON.stringify(r))};
   const dock=await readLens(".vy-player");assert.ok(dock.center[3]>=45&&dock.center[3]<80&&dock.rim[3]>dock.center[3]+15&&dock.rim[3]<120,JSON.stringify(dock));
   assert.equal(await page.locator(".vy-player .vy-time").count(),0);console.log("Dock optical alpha core/rim",JSON.stringify(dock));
   const b=await page.locator(".vy-player").boundingBox(),h=page.viewportSize().height;
   await page.screenshot({path:out+"/dock-optical.png",clip:{x:b.x-12,y:b.y-48,width:b.width+24,height:Math.min(120,h-b.y+48)},timeout:45000});
   const favorite=page.locator(".vy-player").getByRole("button",{name:"Favorite",exact:true});
   assert.equal(await favorite.locator("svg").getAttribute("data-vy-selected"),"false");
   await favorite.click();await page.waitForFunction(()=>document.querySelector('.vy-player [aria-label="Favorite"] svg')?.getAttribute("data-vy-selected")==="true");
   assert.equal(await favorite.getAttribute("aria-pressed"),"true");
   await page.screenshot({path:out+"/dock-favorite.png",clip:{x:b.x-12,y:b.y-48,width:b.width+24,height:Math.min(120,h-b.y+48)},timeout:45000});
   await favorite.click();
   // Drive the real scroll region, leaving the fixed dock stationary.
   // The optical sample must be refreshed rather than freezing the old art.
   const scrollable=page.locator("#scrollable-page");
   const maxScroll=await scrollable.evaluate(e=>e.scrollHeight-e.clientHeight);
   if(maxScroll>80){
     await scrollable.evaluate(e=>e.scrollTo(0,Math.min(e.scrollHeight-e.clientHeight,190)));
     await page.waitForFunction(previous=>{
       const c=document.querySelector(".vy-player>canvas"),r=c.getBoundingClientRect(),h=c.parentElement.getBoundingClientRect();
       const x=Math.round((h.x+h.width/2-r.x)*c.width/r.width),y=Math.round((h.y+h.height/2-r.y)*c.height/r.height);
       const now=c.getContext("2d").getImageData(x,y,1,1).data;
       return Math.abs(now[0]-previous[0])+Math.abs(now[1]-previous[1])+Math.abs(now[2]-previous[2])>12;
     },dock.center,{timeout:25000});
     console.log("Scroll changed the stationary dock optical backdrop");
   }
   await page.getByRole("link",{name:"Search",exact:true}).click();
   const search=await readLens("form[data-vy-material=search-field]");assertConcentrated(search);console.log("Search field optical alpha core/rim",JSON.stringify(search));
   await page.locator(".vy-query input").fill("rose");
   await page.waitForFunction(()=>document.querySelectorAll(".editorial-result").length===6);
   await page.waitForTimeout(350);
   const menu=await readLens(".suggestions[data-vy-material=search-menu]");assertConcentrated(menu);console.log("Search menu optical alpha core/rim",JSON.stringify(menu));
   await page.locator(".vy-query input").press("ArrowDown");
   await page.waitForFunction(()=>document.querySelectorAll('.editorial-genre[data-genre-poster="true"]').length>=8);
   await page.waitForTimeout(350);
   await page.screenshot({path:out+"/search-optical.png",timeout:45000});
   console.log("All three production optical lenses verified");
 }else{
 const glass=async(selector)=>page.locator(selector).evaluate(el=>getComputedStyle(el).backdropFilter);
 assert.match(await glass(".vy-player"),/blur\(17px\)/);
 assert.equal(await page.locator(".vy-player").evaluate(el=>getComputedStyle(el,"::after").display),"none");
 assert.equal(await page.locator(".vy-player .vy-time").count(),0);
 const dock=await page.locator(".vy-player").boundingBox();
 assert.equal(dock.width,668);assert.equal(dock.height,56);
 if(!process.env.VYUNE_SKIP_HOME)await page.screenshot({path:out+"/home.png"});
 // Smaller desktop window shows real artwork passing behind the dock.
 if(!process.env.VYUNE_SKIP_HOME){await page.setViewportSize({width:1440,height:768});
 await page.waitForTimeout(1000);await page.screenshot({path:out+"/dock-over-art.png"});
 const b=await page.locator(".vy-player").boundingBox();await page.screenshot({path:out+"/dock-detail.png",clip:{x:b.x-12,y:b.y-48,width:b.width+24,height:Math.min(120,768-b.y+48)}});
 await page.setViewportSize({width:1440,height:900});}
 const favorite=page.locator(".vy-player").getByRole("button",{name:"Favorite",exact:true});
 const was=await favorite.getAttribute("aria-pressed");await favorite.click();
 await page.waitForFunction(was=>document.querySelector('.vy-player [aria-label="Favorite"]')?.getAttribute("aria-pressed")!==was,was);
 assert.equal(await favorite.locator("svg").getAttribute("data-vy-selected"),was==="true"?"false":"true");
 await favorite.click();
 console.log("Dock material and favorite state verified");
 if(!process.env.VYUNE_QUEUE_ONLY){await page.getByRole("link",{name:"Search",exact:true}).click();
 const input=page.locator(".vy-query input");
 await input.fill("rose");console.log("Search entered");
 const list=page.locator(".crystal-search-suggestions");
 await list.waitFor();console.log("Search visible");
 await page.waitForFunction(()=>document.querySelectorAll(".editorial-result").length===6);
 assert.equal(await list.getByRole("option").count(),9);
 assert.equal(await list.locator(".editorial-completion").count(),3);
 assert.match(await glass(".crystal-search-suggestions"),/blur\(32px\)/);
 assert.match(await glass("form.vy-query"),/blur\(20px\)/);
 const inputBox=await page.locator("form.vy-query").boundingBox(),pageBox=await page.locator("[data-search-scroll]").boundingBox(),listBox=await list.boundingBox();
 assert.ok(Math.abs(inputBox.x+inputBox.width/2-pageBox.x-pageBox.width/2)<2,"search is centered in usable content");
 assert.ok(Math.abs(inputBox.x-listBox.x)<2&&listBox.width<inputBox.width-100,"narrow rich suggestions align to the centered input left edge");
 await input.press("ArrowDown");
 await page.waitForTimeout(300);await page.screenshot({path:out+"/search.png"});
 await input.press("Escape");await list.waitFor({state:"hidden"});
 // Mouse/keyboard selection of metadata must navigate to the exact record
 // even when two displayed titles are similar. No new audio request.
 await input.fill("rose t");await page.waitForFunction(()=>document.querySelectorAll(".editorial-result").length===6);
 for(let i=0;i<4;i++)await input.press("ArrowDown");
 await input.press("Enter");await page.waitForURL(/\/t\/demo-0$/);
 console.log("Rich keyboard selection navigated to catalog record");
 await page.getByRole("link",{name:"Search",exact:true}).click();
 await page.locator(".vy-query input").fill("rose");
 await page.waitForFunction(()=>document.querySelectorAll(".editorial-completion").length===3);
 await page.locator(".editorial-completion").first().click();
 await page.waitForURL(/\/search\?q=rose%20tide/);
 console.log("Native completion opens full search");
 await page.getByRole("link",{name:"Home",exact:true}).click();}
 await page.getByRole("button",{name:"Open full screen player"}).click();
 await page.locator('.vy-full[data-view="art"]').waitFor();console.log("Art visible");
 await page.waitForFunction(()=>document.querySelector(".crystal-active-provider")?.textContent==="LyricsPlus");
 const sleeve=await page.locator(".vy-full .vy-poster").boundingBox();
 assert.ok(sleeve.width>400&&Math.abs(sleeve.width-sleeve.height)<2);
 assert.match(await page.locator(".vy-full .vy-poster").evaluate(el=>getComputedStyle(el).maskImage),/data:image\/png/);
 assert.equal(await page.locator(".salon-art-halo").count(),1);
 const mask=await page.locator(".vy-full .vy-poster").evaluate(el=>getComputedStyle(el).maskImage);
 assert.ok(mask.includes("data:image/png") && !mask.includes("linear-gradient"));
 const capsule=page.locator(".prism-lyrics-capsule");
 assert.equal(await capsule.locator("button").count(),2);
 assert.match(await glass(".prism-lyrics-capsule"),/blur\(17px\)/);
 assert.ok(await capsule.getByRole("button",{name:"Lyrics",exact:true}).isVisible());
 assert.equal(await capsule.locator('[data-vy-symbol="lyrics-provider"]').count(),1);
 const capsuleBox=await capsule.boundingBox(),captionBox=await page.locator(".crystal-active-provider").boundingBox();
 assert.ok(captionBox.y>capsuleBox.y+capsuleBox.height-1,"provider label below the shared capsule");
 assert.ok(Math.abs(captionBox.x+captionBox.width/2-capsuleBox.x-capsuleBox.width/2)<2,"provider label centered below both controls");
 if(!process.env.VYUNE_QUEUE_ONLY){await page.waitForTimeout(500);await page.screenshot({path:out+"/art.png"});
 const trigger=page.getByRole("button",{name:"Lyrics source",exact:true});
 await trigger.click();
 const menu=page.locator(".salon-corner-provider");
 await menu.waitFor();
 assert.equal(await menu.getByRole("menuitemradio").count(),18);
 assert.equal(await menu.getByRole("menuitemradio",{name:/LyricsPlus/}).getAttribute("aria-checked"),"true");
 assert.equal(await menu.getByRole("menuitemradio",{name:/Automatic/}).count(),0);
 assert.equal(await menu.getByRole("menuitemradio",{name:/Musixmatch/}).getAttribute("aria-disabled"),"true");
 await page.waitForTimeout(300);await page.screenshot({path:out+"/providers.png"});
 await menu.getByRole("menuitemradio",{name:/LRCLIB/}).click();
 await page.waitForFunction(()=>document.querySelector(".crystal-active-provider")?.textContent==="LRCLIB");
 await trigger.click();await menu.waitFor();
 assert.equal(await menu.getByRole("menuitemradio",{name:/LRCLIB/}).getAttribute("aria-checked"),"true");
 await menu.getByRole("menuitemradio",{name:/lrc.red/}).click();
 await page.waitForFunction(()=>document.querySelector(".crystal-active-provider")?.textContent==="No source");
 await trigger.click();await menu.waitFor();assert.equal(await menu.locator("[aria-checked=true]").count(),0);
 await menu.getByRole("menuitem",{name:"Use best available"}).click();
 await page.waitForFunction(()=>document.querySelector(".crystal-active-provider")?.textContent==="LyricsPlus");
 console.log("Provider attribution/check, selection, failed match, reset verified");}
 await page.locator(".vy-full").getByRole("button",{name:"Lyrics",exact:true}).click();
 await page.locator('.vy-full[data-view="lyrics"]').waitFor();
 assert.equal(await page.locator(".salon-lyric-tools").isVisible(),false);
 await page.getByRole("button",{name:"Show player controls"}).waitFor();await page.waitForTimeout(400);await page.getByRole("button",{name:"Show player controls"}).click();
 await page.locator(".salon-lyric-toggle").waitFor({state:"visible"});console.log("Focus lyrics reveal verified");
 if(process.env.VYUNE_PRISM_ONLY)console.log("Prism UI and source interactions verified");
 else {
 await page.locator(".vy-full").getByRole("button",{name:"Up Next",exact:true}).click();
 await page.locator(".studio-queue-panel").waitFor();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector(".studio-queue-panel")).backdropFilter.includes("blur(26px)"));
 await page.waitForTimeout(350);await page.screenshot({path:out+"/queue.png"});
 const rows=page.locator(".studio-queue-panel .track-row");
 const current=await page.locator(".studio-queue-panel [aria-current=true] .vy-info strong").textContent();
 const original=await rows.nth(0).locator(".vy-info strong").textContent();
 const grip=await rows.nth(0).locator(".queue-grab").boundingBox(),dest=await rows.nth(3).boundingBox();
 await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await page.mouse.down();await page.waitForTimeout(220);
 await page.mouse.move(grip.x+grip.width/2,dest.y+dest.height-4,{steps:8});
 await page.screenshot({path:out+"/queue-drag.png"});await page.mouse.up();
 await page.waitForFunction(original=>document.querySelector('.studio-queue-panel [data-queue-index="3"] .vy-info strong')?.textContent===original,original);
 assert.equal(await page.locator(".studio-queue-panel [aria-current=true] .vy-info strong").textContent(),current);
 await page.getByRole("button",{name:"Minimize player"}).click();await page.locator(".vy-full").waitFor({state:"hidden"});
 await page.locator(".mc-frame .vy-panel[data-panel=up-next]").waitFor();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector(".mc-frame .vy-panel[data-panel=up-next]")).backdropFilter.includes("blur(28px)"));
 await page.waitForFunction(()=>{
   const p=document.querySelector(".mc-frame .vy-panel[data-panel=up-next]")?.getBoundingClientRect();
   const d=document.querySelector(".vy-player")?.getBoundingClientRect();
   return p&&d&&p.right<=innerWidth&&d.right<=p.left;
 });await page.screenshot({path:out+"/dock-queue.png"});
 await page.getByRole("button",{name:"Close panel"}).click();
 await page.getByRole("button",{name:"Settings",exact:true}).click();
 const toggle=page.getByRole("switch",{name:"Auto DJ",exact:true});await toggle.waitFor();
 if(await toggle.getAttribute("aria-checked")==="false")await toggle.click();
 assert.equal(await toggle.getAttribute("aria-checked"),"true");
 const thumb=await toggle.locator("span").boundingBox();assert.ok(thumb.width/thumb.height>1.3);
 assert.match(await toggle.evaluate(el=>getComputedStyle(el).backgroundImage),/gradient/);
 await page.waitForTimeout(200);await page.screenshot({path:out+"/settings.png"});
 await toggle.click();assert.equal(await toggle.getAttribute("aria-checked"),"false");
 console.log("Native material screenshots, all requested controls and queue verified");
 }
}
} finally {await browser.close();server.stop();}
