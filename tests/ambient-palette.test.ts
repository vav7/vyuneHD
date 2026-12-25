import { expect, test } from "bun:test";
import { paletteOf, meshOf, meshPixels } from "../web/src/lib/artworkColor";
function pixels(...rgb: number[][]) {
  return new Uint8ClampedArray(Array.from({length:4096},(_,i)=>[...rgb[i%rgb.length]!,255]).flat());
}
test("one red hue still produces four separated tonal anchors",()=>{
  const p=paletteOf(pixels([191,28,47]));
  expect(p.length).toBe(4);
  expect(new Set(p).size).toBe(4);
  expect(new Set(p.map(v=>v.split(" ").at(-1))).size).toBe(1);
});
test("neutral art uses neutral tonal anchors, not arbitrary color",()=>{
  const p=paletteOf(pixels([230,230,230]));
  expect(new Set(p).size).toBe(4);
  expect(p.every(v=>v.endsWith(" 0 0)"))).toBe(true);
});
test("two distinct artwork hues survive in the palette",()=>{
  const p=paletteOf(pixels([225,51,106],[34,186,212]));
  expect(new Set(p.map(v=>v.split(" ").at(-1))).size).toBeGreaterThan(1);
});
test("high-chroma art produces a luminous key and a deep shadow, without losing hue",()=>{
  const p=paletteOf(pixels([240,44,76]));
  const [key,...other]=p.map(v=>Number(v.match(/oklch\((\S+)/)?.[1]));
  expect(key!).toBeGreaterThan(.64);
  expect(key!-Math.min(...other)).toBeGreaterThan(.32);
});
test("spatial mesh preserves the arrangement of differently colored regions",()=>{
  const data=new Uint8ClampedArray(64*64*4);
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)data.set(x<32?[225,45,65,255]:[30,100,220,255],(y*64+x)*4);
  const mesh=meshOf(data);
  expect(mesh).toHaveLength(9);
  expect(mesh[0]).toBe(mesh[6]);
  expect(mesh[2]).toBe(mesh[8]);
  expect(mesh[0]).not.toBe(mesh[2]);
});

test("interpolated mesh keeps true neutral and smoothly blends the spatial anchors",()=>{
 const tones=Array.from({length:9},(_,i)=>i%3===0?"oklch(.3 0 0)":i%3===1?"oklch(.5 0 0)":"oklch(.7 0 0)");
 const data=meshPixels(tones,9);
 expect(data[0]).toBe(data[1]);expect(data[1]).toBe(data[2]);expect(data[0]).toBeLessThan(data[4*4]);expect(data[4*4]).toBeLessThan(data[8*4]);expect(data[3]).toBe(255);
});

import { radianceOf } from "../web/src/lib/artworkColor";
import { coverFeatherPixels } from "../web/src/lib/coverFeather";
test("radiance retains pale neutral, deep shadow, blue and restrained warm accents",()=>{
 const src=new Uint8ClampedArray(64*64*4);
 for(let y=0;y<64;y++)for(let x=0;x<64;x++)src.set(
   x<22?[25,40,65,255]:x>43?[215,224,227,255]:[40,120,164,255],(y*64+x)*4);
 const grid=radianceOf(src),data=meshPixels(grid,64);
 expect(grid).toHaveLength(25);
 const sample=(x:number)=>Array.from(data.slice((32*64+x)*4,(32*64+x)*4+3));
 const left=sample(3),mid=sample(32),right=sample(61);
 expect(left[2]).toBeGreaterThan(left[0]);expect(mid[2]).toBeGreaterThan(mid[0]);
 expect(right[0]).toBeGreaterThan(left[0]+70);
 expect(Math.max(...right)-Math.min(...right)).toBeLessThan(38);
});
test("monochrome radiance uses intensity variation without invented color",()=>{
 const src=new Uint8ClampedArray(64*64*4);
 for(let y=0;y<64;y++)for(let x=0;x<64;x++){const v=Math.round(x/63*240);src.set([v,v,v,255],(y*64+x)*4);}
 const texture=meshPixels(radianceOf(src),64);
 expect(texture[0]).toBe(texture[1]);expect(texture[1]).toBe(texture[2]);
 expect(texture[252]).toBeGreaterThan(texture[0]+100);
 expect(texture[252]).toBe(texture[253]);expect(texture[253]).toBe(texture[254]);
});
test("superellipse feather is continuous, symmetric, fully transparent at all four edges",()=>{
 const image=coverFeatherPixels(101);
 const a=(x:number,y:number)=>image[(y*101+x)*4+3]!;
 expect(a(50,50)).toBe(255);
 expect(a(8,50)).toBeGreaterThan(a(4,50));
 expect(a(10,50)).toBe(a(90,50));expect(a(50,10)).toBe(a(10,50));
 for(const pos of [0,25,50,75,100]){
   expect(a(pos,0)).toBe(0);expect(a(0,pos)).toBe(0);
   expect(a(pos,100)).toBe(0);expect(a(100,pos)).toBe(0);
 }
});

test("small warm accent stays local instead of overwhelming a cool cover",()=>{
 const src=new Uint8ClampedArray(64*64*4);
 for(let y=0;y<64;y++)for(let x=0;x<64;x++)src.set(x<14&&y>44?[240,45,50,255]:[39,81,122,255],(y*64+x)*4);
 const grid=meshPixels(radianceOf(src),64);
 const pix=(x:number,y:number)=>Array.from(grid.slice((y*64+x)*4,(y*64+x)*4+3));
 const warm=pix(3,60),cool=pix(60,60);
 expect(warm[0]).toBeGreaterThan(cool[0]+15);
 expect(cool[2]).toBeGreaterThan(cool[0]+25);
});

import { polishedCrystalMesh } from "../web/src/lib/artworkColor";
test("restore Crystal mesh anchor hues and positions exactly, with only gentle polish",()=>{
 const src=new Uint8ClampedArray(64*64*4);
 for(let y=0;y<64;y++)for(let x=0;x<64;x++)src.set(x<32?[225,45,65,255]:[30,100,220,255],(y*64+x)*4);
 const original=meshOf(src);
 const polished=polishedCrystalMesh(original);
 expect(polishedCrystalMesh(original,0)).toEqual(original);
 expect(polished).toHaveLength(9);
 const parts=(s:string)=>s.match(/oklch\(([^ ]+) ([^ ]+) ([^ )]+)\)/)!.slice(1).map(Number);
 original.forEach((tone,i)=>{
   const [L,C,H]=parts(tone),[l,c,h]=parts(polished[i]!);
   expect(h).toBe(H);expect(c!).toBeGreaterThanOrEqual(C!);
   expect(Math.abs(l!-L!)).toBeLessThan(.02);
 });
 const raw=meshPixels(original,64),newTexture=meshPixels(polished,64);
 let difference=0;
 for(let i=0;i<raw.length;i+=4)for(let c=0;c<3;c++)difference+=Math.abs(raw[i+c]!-newTexture[i+c]!);
 expect(difference/(64*64*3)).toBeGreaterThan(0);
 expect(difference/(64*64*3)).toBeLessThan(12);
});
test("polish never injects chroma into a neutral cover",()=>{
 const original=meshOf(pixels([50,50,50],[200,200,200]));
 expect(polishedCrystalMesh(original).every(t=>Number(t.split(" ")[1])===0)).toBe(true);
});
