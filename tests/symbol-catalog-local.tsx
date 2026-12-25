import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {chromium} from "playwright";
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import * as icons from "../web/src/components/icons/SfIcons";
const cases:{name:string;draw:(size:number)=>React.ReactNode}[]=[];
for(const [name,Icon] of Object.entries(icons)){
  if(name==="TransportSymbol"||name==="StageViewSymbol"||name==="Star"||name==="LyricsSymbol")continue;
  const Component=Icon as React.ComponentType<{size:number}>;
  cases.push({name,draw:size=><Component size={size}/>});
}
for(const name of ["previous","play","pause","next"] as const)cases.push({name:"Transport / "+name,draw:size=><span style={{width:size,height:size,display:"grid",placeItems:"center"}}><icons.TransportSymbol name={name}/></span>});
for(const mode of ["Art","Lyrics","MV","Up Next"] as const) for(const active of [false,true])cases.push({name:mode+(active?" / active":" / resting"),draw:()=> <icons.StageViewSymbol mode={mode} active={active}/>});
for(const selected of [false,true])cases.push({name:"Favorite / "+(selected?"filled":"outline"),draw:size=><icons.Star size={size} selected={selected}/>});
for(const active of [false,true])cases.push({name:"Lyrics dock / "+(active?"filled":"outline"),draw:size=><icons.LyricsSymbol size={size} active={active}/>});
const body=renderToStaticMarkup(<main><header><h1>Vyune • Optical symbol audit</h1><p>Original 24-point family • 19px dock scale + 28px inspection scale • selected variants</p></header><div className="grid">{cases.map(({name,draw})=><article key={name}><div className="symbols"><div className="small">{draw(19)}</div><div className="large">{draw(28)}</div></div><span>{name}</span></article>)}</div></main>);
const html=`<!doctype html><html><head><meta charset=utf-8><style>*{box-sizing:border-box}body{font-family:system-ui,sans-serif;color:#f7f8fa;background:#131518;margin:0;padding:30px}h1{font-size:28px;margin:0 0 3px;font-weight:650}p{color:#babdc6;font-size:14px;margin:0 0 21px}.grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}article{min-height:82px;border:1px solid #ffffff10;background:#ffffff05;border-radius:10px;display:grid;align-content:center;justify-items:center;gap:7px}article span{font-size:11px;color:#d0d4db;white-space:nowrap}.symbols{display:flex;align-items:center;gap:20px}.small svg{width:19px;height:19px}.large svg{width:28px;height:28px}.symbols svg{display:block;overflow:visible}.large{color:#fff}.small{color:#ebeef5}</style></head><body>${body}</body></html>`;
const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:()=>new Response(html,{headers:{"content-type":"text/html"}})});
const browser=await chromium.launch({...(process.env.VYUNE_CHROMIUM?{executablePath:process.env.VYUNE_CHROMIUM}:{channel:"chrome"}),args:["--no-sandbox","--disable-gpu","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:980}});
 await page.goto(server.url.origin);
 const audit=await page.locator("article svg").evaluateAll(nodes=>nodes.map(n=>{
   const s=n as SVGSVGElement,b=s.getBBox(),v=s.viewBox.baseVal;
   return {name:s.closest("article")?.querySelector("span:last-child")?.textContent,inside:b.width>0&&b.height>0&&b.x>=v.x-.05&&b.y>=v.y-.05&&b.x+b.width<=v.x+v.width+.05&&b.y+b.height<=v.y+v.height+.05};
 }));
 assert.equal(audit.length,cases.length*2);assert.ok(audit.every(r=>r.inside),JSON.stringify(audit.filter(r=>!r.inside)));
 const out=process.env.VYUNE_ACCESS_ARTIFACTS||"/tmp/vyune-symbols";await mkdir(out,{recursive:true});await page.screenshot({path:out+"/symbols.png",fullPage:true});
 console.log("Checked",cases.length,"symbol variants at 19px and 28px:",audit.length,"unclipped vector instances");
}finally{await browser.close();server.stop();}
