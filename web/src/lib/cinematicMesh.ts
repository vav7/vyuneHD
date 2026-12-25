/**
 * Artwork-derived cinematic illumination.
 * A photographic mesh is not a stretched average of the image. Extract
 * independently exposed light, midtone, shadow and (when present) a real
 * contrasting chromatic accent. Blend broad directional light pools in
 * OKLab, maintaining a dark floor and a luminous key. No hard-coded hues.
 */
export type Lab = [number,number,number];
export interface CinematicPalette {
  shadow:Lab;
  middle:Lab;
  highlight:Lab;
  accent?:Lab;
  accentX?:number;
  accentY?:number;
}
export function isCinematicPalette(value:unknown):value is CinematicPalette{
 if(!value||typeof value!=="object")return false;
 const p=value as Partial<CinematicPalette>;
 const lab=(x:unknown):x is Lab=>Array.isArray(x)&&x.length===3&&x.every(Number.isFinite)&&x[0]>=0&&x[0]<=1&&Math.abs(x[1])<=.5&&Math.abs(x[2])<=.5;
 const coord=(x:unknown)=>x===undefined||typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1;
 return lab(p.shadow)&&lab(p.middle)&&lab(p.highlight)&&(p.accent===undefined||lab(p.accent))&&coord(p.accentX)&&coord(p.accentY);
}
const srgbToLinear=(v:number)=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4;
const linearTable=Array.from({length:256},(_,i)=>srgbToLinear(i));
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
const mix=(a:Lab,b:Lab,t:number):Lab=>[a[0]*(1-t)+b[0]*t,a[1]*(1-t)+b[1]*t,a[2]*(1-t)+b[2]*t];
function rgbLab(r:number,g:number,b:number):Lab{
  const R=linearTable[r]!,G=linearTable[g]!,B=linearTable[b]!;
  const l=Math.cbrt(.412222*R+.536333*G+.051446*B),m=Math.cbrt(.211903*R+.6807*G+.107397*B),s=Math.cbrt(.088302*R+.281719*G+.629979*B);
  return [.210454*l+.793618*m-.004072*s,1.977998*l-2.428592*m+.450594*s,.025904*l+.782772*m-.808676*s];
}
const hue=(lab:Lab)=>((Math.atan2(lab[2],lab[1])*180/Math.PI)+360)%360;
const delta=(a:number,b:number)=>Math.min(Math.abs(a-b),360-Math.abs(a-b));
const chroma=(lab:Lab)=>Math.hypot(lab[1],lab[2]);
function tint(lab:Lab,L:number,strength:number,limit:number):Lab{
  const C=chroma(lab);
  if(C<.009)return [L,0,0]; // monochrome covers stay monochrome
  const k=Math.min(strength,limit/C);
  return [L,lab[1]*k,lab[2]*k];
}
function mean(pixels:Lab[]):Lab{
  if(!pixels.length)return [.44,0,0];
  const sum=pixels.reduce<Lab>((a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],[0,0,0]);
  return [sum[0]/pixels.length,sum[1]/pixels.length,sum[2]/pixels.length];
}
export function cinematicPaletteOf(data:Uint8ClampedArray,width=64,height=64):CinematicPalette{
  const list:{lab:Lab;x:number;y:number}[]=[];
  const bins=Array.from({length:24},()=>({weight:0,count:0,a:0,b:0,l:0,x:0,y:0}));
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;if(data[i+3]!<150)continue;
    const lab=rgbLab(data[i]!,data[i+1]!,data[i+2]!);
    const u=x/Math.max(1,width-1),v=y/Math.max(1,height-1);
    list.push({lab,x:u,y:v});
    const C=chroma(lab);if(C<.045||lab[0]<.10||lab[0]>.97)continue;
    const bin=bins[Math.round(hue(lab)/15)%24]!;
    // Independent coverage and chroma let a small red detail survive
    // without taking over an otherwise blue artwork.
    const w=C*C;
    bin.weight+=w;bin.count++;bin.a+=lab[1]*w;bin.b+=lab[2]*w;bin.l+=lab[0]*w;bin.x+=u*w;bin.y+=v*w;
  }
  const sorted=list.map(p=>p.lab).sort((a,b)=>a[0]-b[0]),n=sorted.length;
  const band=(lo:number,hi:number)=>mean(sorted.slice(Math.floor(n*lo),Math.max(Math.floor(n*lo)+1,Math.ceil(n*hi))));
  const dark=band(.04,.24),mid=band(.32,.66);
  const lights=sorted.slice(Math.floor(n*.76),Math.ceil(n*.96));
  let light=mean(lights);
  const lightBins=Array.from({length:12},()=>[] as Lab[]);
  for(const sample of lights)if(chroma(sample)>.065)lightBins[Math.round(hue(sample)/30)%12]!.push(sample);
  const topLight=lightBins.sort((a,b)=>b.length-a.length)[0]!;
  if(topLight.length>lights.length*.37)light=mix(light,mean(topLight),.64);
  const shadow=tint(dark,clamp(.14+dark[0]*.35,.18,.32),1.04,.095);
  const middle=tint(mid,clamp(.24+mid[0]*.41,.35,.51),1.15,.135);
  const highlight=tint(light,clamp(.40+light[0]*.31,.52,.69),.98,.095);
  const ranked=bins.map((bin,i)=>({...bin,h:i*15})).sort((a,b)=>b.weight-a.weight);
  const dominant=[...ranked].sort((a,b)=>b.count-a.count||b.weight-a.weight)[0]!;
  const candidate=ranked.find(b=>b.weight>0&&b.count>=Math.max(5,n*.004)&&b.weight>=dominant.weight*.032&&delta(b.h,dominant.h)>=65);
  if(!candidate||dominant.weight===0)return {shadow,middle,highlight};
  const accentRaw:Lab=[candidate.l/candidate.weight,candidate.a/candidate.weight,candidate.b/candidate.weight];
  return {shadow,middle,highlight,accent:tint(accentRaw,clamp(.24+accentRaw[0]*.20,.29,.40),.67,.12),accentX:candidate.x/candidate.weight,accentY:candidate.y/candidate.weight};
}
function toRGB(lab:Lab):[number,number,number] {
  const [L,A,B]=lab;
  const l=(L+.3963377774*A+.2158037573*B)**3,m=(L-.1055613458*A-.0638541728*B)**3,s=(L-.0894841775*A-1.2914855480*B)**3;
  const encode=(v:number)=>Math.round(clamp(v<=.0031308?12.92*v:1.055*Math.pow(Math.max(v,0),1/2.4)-.055,0,1)*255);
  return [encode(4.0767416621*l-3.3077115913*m+.2309699292*s),encode(-1.2684380046*l+2.6097574011*m-.3413193965*s),encode(-.0041960863*l-.7034186147*m+1.707614701*s)];
}
function localGrid(grid:string[]|undefined){
  if(!grid||grid.length!==25)return null;
  return grid.map(t=>{
    const [,L,C,H]=t.match(/oklch\(([^ ]+) ([^ ]+) ([^ )]+)\)/)||[];
    const h=Number(H)*Math.PI/180;return [Number(L),Number(C)*Math.cos(h),Number(C)*Math.sin(h)] as Lab;
  });
}
export function cinematicPixels(palette:CinematicPalette,radiance?:string[],size=112):Uint8ClampedArray{
  const out=new Uint8ClampedArray(size*size*4),grid=localGrid(radiance);
  const {shadow,middle,highlight,accent}=palette;
  const deep=tint(shadow,Math.max(.18,shadow[0]-.045),1,.10);
  const steel=tint(mix(middle,highlight,.44),Math.min(.58,(middle[0]+highlight[0])*.50),1,.105);
  const luminous=tint(highlight,Math.min(.71,highlight[0]+.025),1,.10);
  const softAccent=accent? tint(mix(shadow,accent,.64),Math.max(.30,(shadow[0]+accent[0])*.5),1,.115):tint(middle,Math.max(.30,middle[0]-.045),1,.12);
  const gauss=(x:number,y:number,cx:number,cy:number,sx:number,sy:number)=>Math.exp(-.5*((x-cx)/sx)**2-.5*((y-cy)/sy)**2);
  const loc=(x:number,y:number):Lab=>{
    const u=clamp(x,0,1)*4,v=clamp(y,0,1)*4,ix=Math.min(3,Math.floor(u)),iy=Math.min(3,Math.floor(v));
    return mix(mix(grid![iy*5+ix]!,grid![iy*5+ix+1]!,u-ix),mix(grid![(iy+1)*5+ix]!,grid![(iy+1)*5+ix+1]!,u-ix),v-iy);
  };
  const accentX=.14+.24*(palette.accentX??.35);
  const accentY=.44+.20*(palette.accentY??.55);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/Math.max(size-1,1),v=y/Math.max(size-1,1);
    // Strong directional contrast: broad pale light toward the right;
    // separate shadows anchor the left and lower-center. A genuine accent
    // creates one small color pool rather than a uniform wash.
    let c:Lab=deep;
    const pool=(tone:Lab,cx:number,cy:number,sx:number,sy:number,gain:number)=>{
      c=mix(c,tone,gauss(u,v,cx,cy,sx,sy)*gain);
    };
    pool(middle,.43,.10,.52,.31,.96);
    pool(steel,.03,.28,.29,.46,.84);
    pool(luminous,.78,.61,.29,.28,.98);
    pool(steel,.98,.91,.28,.26,.65);
    pool(luminous,.06,.96,.22,.22,.72);
    pool(deep,.40,.93,.21,.35,.92);
    pool(deep,.12,.48,.17,.30,.68);
    pool(softAccent,accentX,accentY,.18,.20,accent?.88:.42);
    // Real smaller-scale source structure, but not a flattened grey mean.
    if(grid)c=mix(c,loc(u,v),.09);
    out.set([...toRGB(c),255],(y*size+x)*4);
  }
  return out;
}
