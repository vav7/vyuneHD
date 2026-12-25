import {chromium} from "playwright";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
const out=process.env.VYUNE_AMBIENT_ARTIFACTS || "/tmp/vy-v12-visual"; await mkdir(out,{recursive:true});
const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch(req){const p=new URL(req.url).pathname;return new Response(Bun.file("dist"+(p==="/"||!p.includes(".")?"/index.html":p)));}});
const base=server.url.origin;
const browser=await chromium.launch({...(process.env.VYUNE_CHROMIUM ? {executablePath:process.env.VYUNE_CHROMIUM} : {channel:"chrome"}),args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"]});
try {
 const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:"block"});
 page.on("pageerror",err=>console.error("pageerror",err.message));page.setDefaultTimeout(10000);
 const tracks=["Rose Tide","Glass Shore","Aqua Film","Night Arcade","Amber Roads","Azure Lines"].map((title,i)=>({id:"demo-"+i,source:"yt",title,artists:["Studio Demo"],album:"Sample Collection",duration:120,thumb:base+"/art/"+i+".svg"}));
 await page.addInitScript(({tracks,index})=>{localStorage.setItem("vy-theme","dark");localStorage.setItem("vy-view","art");localStorage.setItem("vy-live-art","off");localStorage.setItem("vy-sound","off");localStorage.setItem("mc-player",JSON.stringify({queue:tracks,index,autoDj:false}));},{tracks,index:Number(process.env.VYUNE_DEMO_TRACK||0)});
 function art(i){const [a,b]=[["#cc2848","#6a1033"],["#3f9c9d","#71d0ce"],["#124f9b","#FF9965"],["#523068","#b0a0e0"],["#975217","#f6aa41"],["#14738c","#c5d7eb"]][i%6];return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient></defs><rect width="500" height="500" fill="url(#g)"/><circle cx="260" cy="220" r="124" fill="'+a+'"/><path d="M0 300Q250 120 500 350V500H0Z" fill="'+b+'"/><text x="42" y="442" fill="white" font-size="23" font-family="sans-serif">VYUNE · STUDIO '+(i+1)+'</text></svg>';}
 await page.route("**/*",route=>{let u=new URL(route.request().url());if(u.origin!==base)return route.abort();if(u.pathname.startsWith("/art/")||u.pathname==="/api/img")return route.fulfill({contentType:"image/svg+xml",body:art(Number(decodeURIComponent(u.href).match(/art\/(\d)/)?.[1]||0))});if(u.pathname==="/demo-motion.m3u8")return route.abort();if(u.pathname.startsWith("/api/"))return route.fulfill({json:u.pathname==="/api/home"?{global:{tracks},newReleases:tracks.map(t=>({...t,subtitle:t.artists[0]})),genres:{rows:[]}}:u.pathname==="/api/suggest"?{items:["rose tide","rose tide album","rose tide studio demo"],rows:[]}:u.pathname==="/api/mv/resolve"?{videoId:null,available:false}:u.pathname==="/api/artist"?{id:"UC-demo",name:"Studio Demo",topSongs:tracks,sections:[],similar:[],discography:[],description:"Synthetic artist layout fixture."}:u.pathname==="/api/apple-artist"?{wide:base+"/art/2.svg",wideMotion:base+"/demo-motion.m3u8"}:{} });return route.continue();});
 await page.goto(base);
 await page.locator(".vy-feature").first().waitFor();
 await page.waitForTimeout(850);
 await page.screenshot({path:out+"/home.png"});
 const dock=await page.locator(".vy-player").boundingBox(); assert.equal(dock.width,668); assert.equal(dock.height,56); assert.equal(await page.locator('.mc-frame .ambient-field').count(),2); console.log("dock",dock);
 await page.getByRole("button",{name:"Open full screen player"}).hover();
 await page.waitForTimeout(300);
 assert.equal(await page.locator(".cover-preview").count(),0); console.log("No hover preview");
 await page.getByRole("button",{name:"Open full screen player"}).click();
 await page.locator(".vy-full").waitFor();await page.waitForTimeout(900);
 await page.screenshot({path:out+"/art.png"});
 console.log("stage art",await page.locator(".vy-full .vy-poster").boundingBox(),"stage control",await page.locator(".stage-controls").boundingBox());
 await page.getByRole("button",{name:"MV",exact:true}).click(); await page.waitForTimeout(700);
 console.log("MV status",await page.locator(".film-status").textContent());
 await page.getByRole("button",{name:"Minimize player"}).click();await page.waitForTimeout(450);
 await page.goto(base+"/search");
 const field=page.locator("input[aria-label=\"Search catalog\"]");
 await field.fill("rose");await page.waitForTimeout(700);const choices=await page.locator(".suggestions [role=option]").allTextContents(); assert.deepEqual(choices,["rose tide","rose tide album","rose tide studio demo"]); console.log("suggestions",choices);
 await page.screenshot({path:out+"/search.png"});
 await field.press("ArrowDown"); await field.press("Enter");
 await page.waitForURL(/q=rose%20tide/); console.log("Keyboard suggestion selected");
 await page.goto(base+"/artist/UC-demo");
 await page.locator('.artist-banner[data-motion="true"]').waitFor(); await page.waitForTimeout(500);
 const plane=await page.locator("#artist-plane").boundingBox(); const banner=await page.locator(".artist-banner").boundingBox();
 assert.equal(plane.x,0); assert.equal(plane.width,1440); assert.ok(banner.height>=600);
 console.log("Artist plane (poster fixture, no media playback)",plane,banner);
 await page.screenshot({path:out+"/artist.png"});

} finally {await browser.close();server.stop();}
