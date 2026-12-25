// A single continuous superelliptical feather. No rectangular blur border,
// no duplicated fading axes. It preserves most of the sharp image and
// softens corners/edges all the way to zero alpha.
export function coverFeatherPixels(size=192):Uint8ClampedArray {
  const result=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const nx=Math.abs((x/Math.max(size-1,1))*2-1);
    const ny=Math.abs((y/Math.max(size-1,1))*2-1);
    const d=(nx**8+ny**8)**(1/8);
    const t=Math.min(1,Math.max(0,(d-.81)/.19));
    const a=1-t*t*(3-2*t);
    result.set([255,255,255,Math.round(a*255)],(y*size+x)*4);
  }
  return result;
}
let mask:string|undefined;
export function coverFeatherURL(){
  if(mask)return mask;
  const size=192;
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext("2d");
  if(!ctx)return null;
  const image=ctx.createImageData(size,size);
  image.data.set(coverFeatherPixels(size));
  ctx.putImageData(image,0,0);
  mask=canvas.toDataURL("image/png");
  return mask;
}
