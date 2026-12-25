import {test,expect} from "bun:test";
import {cinematicPaletteOf,cinematicPixels} from "../web/src/lib/cinematicMesh";
import {radianceOf} from "../web/src/lib/artworkColor";
const fixture=(fn:(x:number,y:number)=>number[])=>{
 const p=new Uint8ClampedArray(64*64*4);
 for(let y=0;y<64;y++)for(let x=0;x<64;x++)p.set([...fn(x,y),255],(y*64+x)*4);
 return p;
};
const cool=fixture((x,y)=>x<14&&y>45?[194,36,43]:x>36&&y<35?[170,196,205]:x<30?[14,34,65]:[58,97,125]);
const rgb=(p:Uint8ClampedArray,x:number,y:number,s=112)=>Array.from(p.slice((y*s+x)*4,(y*s+x)*4+3));
const lum=(c:number[])=>.2126*c[0]!+.7152*c[1]!+.0722*c[2]!;
test("real cool poster retains distinct shadow, bright key and warm local accent",()=>{
 const pal=cinematicPaletteOf(cool);
 expect(pal.accent).toBeDefined();
 const p=cinematicPixels(pal,radianceOf(cool));
 const shadow=rgb(p,48,96),light=rgb(p,89,54),accent=rgb(p,21,66);
 expect(lum(light)-lum(shadow)).toBeGreaterThan(48);
 expect(light[2]).toBeGreaterThan(light[0]);
 expect(shadow[2]).toBeGreaterThan(shadow[0]);
 expect(accent[0]-accent[2]).toBeGreaterThan(shadow[0]-shadow[2]+20);
});
test("true monochrome keeps independently lit neutral tones, without invented hues",()=>{
 const mono=fixture((x,y)=>{const v=(x*2+y)%230;return [v,v,v]});
 const pal=cinematicPaletteOf(mono),p=cinematicPixels(pal,radianceOf(mono));
 expect(pal.accent).toBeUndefined();
 expect(rgb(p,48,96)[0]).toBe(rgb(p,48,96)[2]);
 expect(lum(rgb(p,89,54))-lum(rgb(p,48,96))).toBeGreaterThan(40);
});
test("single-hue art remains that hue while light and deep shadows stay distinct",()=>{
 const red=fixture((x,y)=>[160+Math.floor(x/2),32+y%12,40+y%16]);
 const pal=cinematicPaletteOf(red),p=cinematicPixels(pal,radianceOf(red));
 expect(pal.accent).toBeUndefined();
 const key=rgb(p,89,54),shadow=rgb(p,48,96);
 expect(key[0]).toBeGreaterThan(key[2]);expect(shadow[0]).toBeGreaterThan(shadow[2]);
 expect(lum(key)-lum(shadow)).toBeGreaterThan(35);
});
