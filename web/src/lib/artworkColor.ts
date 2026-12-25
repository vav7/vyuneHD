import { useQuery } from '@tanstack/react-query';
import { proxiedImg } from './api';
import { sizedArtwork } from './artwork';

export interface ArtworkColor {
  /** The background colour behind the page ("joe colour"). */
  background: string;
  /** Whether text on it should be light (a dark colour) or dark. */
  dark: boolean;
  /** How light the picture itself is (0–1): a pale poster is toned down, a dark one left rich. */
  lum?: number;
  /** Up to four deep glass tones, one per dominant hue of the picture. */
  palette?: string[];
  /** Spatial tones sampled in cover order (3 rows × 3 columns). */
  mesh?: string[];
}

const cache = new Map<string, ArtworkColor>();
const pending = new Map<string, Promise<ArtworkColor>>();
const STORAGE_PREFIX = 'vyune-artwork-color-v10:';

/** Every size of one picture is one colour: key on the 64px copy that is measured. */
const colorKey = (url: string) => sizedArtwork(url, 64);

function readCached(rawUrl: string): ArtworkColor | null {
  const url = colorKey(rawUrl);
  const memory = cache.get(url);
  if (memory) return memory;
  try {
    const saved = localStorage.getItem(`${STORAGE_PREFIX}${url}`);
    if (!saved) return null;
    const value = JSON.parse(saved) as { background?: unknown; dark?: unknown; lum?: unknown; palette?: unknown; mesh?: unknown };
    if (typeof value.background !== 'string' || !value.background.startsWith('oklch(') || typeof value.dark !== 'boolean') return null;
    const color = { background: value.background, dark: value.dark, lum: typeof value.lum === 'number' ? value.lum : undefined, palette: Array.isArray(value.palette) ? value.palette.filter((c): c is string => typeof c === 'string') : undefined, mesh: Array.isArray(value.mesh) ? value.mesh.filter((c): c is string => typeof c === "string") : undefined };
    cache.set(url, color);
    return color;
  } catch {
    return null;
  }
}

function writeCached(rawUrl: string, color: ArtworkColor) {
  const url = colorKey(rawUrl);
  cache.set(url, color);
  while (cache.size > 160) cache.delete(cache.keys().next().value!);
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${url}`, JSON.stringify(color));
    const keys = Object.keys(localStorage).filter((key) => key.startsWith(STORAGE_PREFIX));
    // Palette entries are tiny; keep the per-browser cache bounded.
    while (keys.length > 160) localStorage.removeItem(keys.shift()!);
  } catch {
    // Private browsing or a full storage quota can disable persistent cache.
  }
}

// Cluster chromatic pixels in perceptual hue space, weighting coverage by chroma.
export function paletteOf(data: Uint8ClampedArray) {
  const bins = Array.from({length:24}, (_,i) => ({h:i*15, weight:0, light:0, chroma:0}));
  const linear = Array.from({length:256}, (_,i) => i <= 10 ? i/3294.6 : ((i/255+.055)/1.055)**2.4);
  for(let i=0;i<data.length;i+=4) {
    if(data[i+3]<192) continue;
    const r=linear[data[i]], g=linear[data[i+1]], b=linear[data[i+2]];
    const l=Math.cbrt(.412222*r+.536333*g+.051446*b);
    const m=Math.cbrt(.211903*r+.6807*g+.107397*b);
    const s=Math.cbrt(.088302*r+.281719*g+.629979*b);
    const L=.210454*l+.793618*m-.004072*s;
    const x=1.977998*l-2.428592*m+.450594*s;
    const y=.025904*l+.782772*m-.808676*s;
    const C=Math.hypot(x,y);
    if(L<.16 || L>.96 || C<.035) continue;
    const bin=bins[Math.round(Math.atan2(y,x)*12/Math.PI+24)%24];
    const weight=C*C*(bin.h>=30 && bin.h<=75 && C<.11 ? .3 : 1);
    bin.weight+=weight;
    bin.light+=L*weight;
    bin.chroma+=C*weight;
  }
  const chosen:typeof bins=[];
  for(const bin of bins.sort((a,b)=>b.weight-a.weight)) {
    if(bin.weight<.12 || chosen.length===4) break;
    if(chosen.every(other=>Math.abs(other.h-bin.h)>=45 && Math.abs(other.h-bin.h)<=315)) chosen.push(bin);
  }
  // Four distinct tonal anchors even for a monochromatic cover. Preserve the
  // source hue rather than inventing an unrelated complementary colour.
  if (!chosen.length) return ["oklch(.66 0 0)", "oklch(.42 0 0)", "oklch(.30 0 0)", "oklch(.17 0 0)"];
  const offsets = [.22, .065, -.015, -.21];
  const multipliers = [1.35, 1.18, 1.10, .78];
  return offsets.map((offset, i) => {
    const { h, weight, light, chroma } = chosen[i % chosen.length]!;
    const L = Math.min(.77, Math.max(.17, .34 + .32 * light / weight + offset));
    const C = Math.min(.24, Math.max(.025, chroma / weight * multipliers[i]!));
    return "oklch(" + L.toFixed(3) + " " + C.toFixed(3) + " " + h + ")";
  });
}

// Spatial mesh, sampled once from the same 64px decoded cover. Local hue
// clusters preserve the position of colored areas instead of averaging the
// entire sleeve into a single muddy hue. True monochrome remains neutral.
export function meshOf(data: Uint8ClampedArray, width=64, height=64): string[] {
  const tones:string[]=[];
  for(let y=0;y<3;y++)for(let x=0;x<3;x++){
    const pixels:number[]=[];
    let light=0,n=0;
    for(let row=Math.floor(y*height/3);row<Math.floor((y+1)*height/3);row++)
      for(let col=Math.floor(x*width/3);col<Math.floor((x+1)*width/3);col++){
        const i=(row*width+col)*4;
        if(data[i+3]!<192)continue;
        pixels.push(data[i]!,data[i+1]!,data[i+2]!,data[i+3]!);
        light+=(.2126*data[i]!+.7152*data[i+1]!+.0722*data[i+2]!)/255;n++;
      }
    const source=paletteOf(new Uint8ClampedArray(pixels))[0]!;
    const [,l,c,h]=source.match(/oklch\(([^ ]+) ([^ ]+) ([^ )]+)\)/)||[];
    const lum=n?light/n:0;
    const L=Math.max(.21,Math.min(.76,.27+lum*.50+(Number(l)-.55)*.26));
    const C=Math.max(0,Math.min(.22,Number(c)*.87));
    tones.push("oklch("+L.toFixed(3)+" "+C.toFixed(3)+" "+h+")");
  }
  return tones;
}
/**
 * The approved Salon Crystal field: preserve its nine original anchors
 * verbatim in position and hue, gently increase chroma and tonal range.
 * No new color pools, averages or palette reordering.
 */
export function polishedCrystalMesh(mesh:string[],strength=1): string[]{
  const k=Math.max(0,Math.min(1,strength));
  if(k===0)return [...mesh];
  return mesh.map(tone=>{
    const m=tone.match(/^oklch\(([^ ]+) ([^ ]+) ([^ )]+)\)$/);
    if(!m)return tone;
    const L=Number(m[1]),C=Number(m[2]),H=m[3];
    const polishedL=Math.max(.18,Math.min(.79,.50+(L-.50)*(1+.045*k)));
    const polishedC=Math.max(0,Math.min(.24,C*(1+.08*k)));
    return "oklch("+polishedL.toFixed(4)+" "+polishedC.toFixed(4)+" "+H+")";
  });
}
/**
 * Sample actual cover luminance and hue through a Gaussian local aperture,
 * not the most saturated hue in each tile. This retains pale highlights,
 * shadows, neutral photos and small color accents. One decode per cover.
 */
export function radianceOf(data:Uint8ClampedArray,width=64,height=64):string[]{
  const linear=Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
  const out:string[]=[];
  // Precompute perceptual chroma once. Weight only actual local accents;
  // saturated highlights are not promoted to a whole-screen dominant hue.
  const labs=Array.from({length:width*height},(_,p)=>{
    const i=p*4,r=linear[data[i]!]!,g=linear[data[i+1]!]!,b=linear[data[i+2]!]!;
    const l=Math.cbrt(.412222*r+.536333*g+.051446*b),m=Math.cbrt(.211903*r+.6807*g+.107397*b),z=Math.cbrt(.088302*r+.281719*g+.629979*b);
    const a=1.977998*l-2.428592*m+.450594*z,bb=.025904*l+.782772*m-.808676*z;
    return {a,b:bb,c:Math.hypot(a,bb)};
  });
  const grid=5;
  for(let gy=0;gy<grid;gy++)for(let gx=0;gx<grid;gx++){
    const cx=gx/(grid-1),cy=gy/(grid-1);
    let r=0,g=0,b=0,total=0,accentA=0,accentB=0,accentWeight=0;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=(y*width+x)*4;
      const alpha=data[i+3]!/255;
      if(alpha<.08)continue;
      const dx=x/Math.max(1,width-1)-cx,dy=y/Math.max(1,height-1)-cy;
      const distance=dx*dx+dy*dy;if(distance>.18)continue;
      const w=Math.exp(-distance/(2*.153*.153))*alpha;
      r+=linear[data[i]!]!*w;g+=linear[data[i+1]!]!*w;b+=linear[data[i+2]!]!*w;total+=w;
      const lab=labs[y*width+x]!;
      if(lab.c>.105){const aw=w*lab.c*lab.c;accentA+=lab.a*aw;accentB+=lab.b*aw;accentWeight+=aw;}
    }
    if(!total){out.push("oklch(.27 0 0)");continue;}
    r/=total;g/=total;b/=total;
    const l=Math.cbrt(.412222*r+.536333*g+.051446*b);
    const m=Math.cbrt(.211903*r+.6807*g+.107397*b);
    const z=Math.cbrt(.088302*r+.281719*g+.629979*b);
    const L=.210454*l+.793618*m-.004072*z;
    let A=1.977998*l-2.428592*m+.450594*z;
    let B=.025904*l+.782772*m-.808676*z;
    // Small, genuinely saturated features (e.g. red lettering on a blue
    // film poster) contribute a limited pool of light near their position.
    // A neutral photograph still has exactly zero chroma.
    if(accentWeight>0){
      const amount=Math.min(.26,Math.sqrt(accentWeight/total)*1.6);
      A=A*(1-amount)+(accentA/accentWeight)*amount;
      B=B*(1-amount)+(accentB/accentWeight)*amount;
    }
    const chroma=Math.hypot(A,B);
    // Soft exposure rolloff; deeper shadows, clean highlights.
    const light=Math.max(.13,Math.min(.84,.085+.91*L));
    const C=chroma<.005?0:Math.min(.19,chroma*1.10);
    const H=C===0?0:(Math.atan2(B,A)*180/Math.PI+360)%360;
    out.push("oklch("+light.toFixed(4)+" "+C.toFixed(4)+" "+H.toFixed(2)+")");
  }
  return out;
}
/** A real interpolated color mesh: sample the OKLab coordinates and
 * smoothly interpolate between neighbouring vertices. Convert once to sRGB
 * pixels at tiny resolution; CSS only moves the resulting texture. */
export function meshPixels(mesh:string[],size=64):Uint8ClampedArray {
  const vertices=mesh.map(tone=>{
    const [,L,C,H]=tone.match(/oklch\(([^ ]+) ([^ ]+) ([^ )]+)\)/)||[];
    const h=Number(H)*Math.PI/180;
    return [Number(L),Number(C)*Math.cos(h),Number(C)*Math.sin(h)];
  });
  const side=Math.sqrt(vertices.length);
  if(!Number.isInteger(side)||side<2)throw Error("Mesh must have a square grid");
  const extent=side-1;
  const data=new Uint8ClampedArray(size*size*4);
  const ease=(v:number)=>v*v*(3-2*v);
  const toSrgb=(v:number)=>Math.round(Math.max(0,Math.min(1,v<=.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055))*255);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/Math.max(1,size-1)*extent,v=y/Math.max(1,size-1)*extent;
    const ax=Math.min(extent-1,Math.floor(u)),ay=Math.min(extent-1,Math.floor(v));
    const sx=ease(u-ax),sy=ease(v-ay);
    const [L,A,B]=[0,1,2].map(i=>(1-sy)*((1-sx)*vertices[ay*side+ax]![i]!+sx*vertices[ay*side+ax+1]![i]!)+sy*((1-sx)*vertices[(ay+1)*side+ax]![i]!+sx*vertices[(ay+1)*side+ax+1]![i]!));
    const l=(L!+.3963377774*A!+.2158037573*B!)**3,m=(L!-.1055613458*A!-.0638541728*B!)**3,z=(L!-.0894841775*A!-1.2914855480*B!)**3;
    data.set([toSrgb(4.0767416621*l-3.3077115913*m+.2309699292*z),toSrgb(-1.2684380046*l+2.6097574011*m-.3413193965*z),toSrgb(-.0041960863*l-.7034186147*m+1.7076147010*z),255],(y*size+x)*4);
  }
  return data;
}
async function measure(url: string): Promise<ArtworkColor> {
  const image = new Image();
  image.decoding = 'async';
  // Apple artwork supports anonymous CORS. Keep the image proxy as a fallback.
  const source = colorKey(url);
  if (!/^https?:\/\//i.test(source)) {
    image.src = source;
    await image.decode();
  } else if (/^https:\/\/[^/]+\.mzstatic\.com\//i.test(source)) {
    image.crossOrigin = 'anonymous';
    image.src = source;
    await image.decode().catch(() => {
      image.src = proxiedImg(source);
      return image.decode();
    });
  } else {
    image.src = proxiedImg(source);
    await image.decode();
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0, 64, 64);
  const data=context.getImageData(0,0,64,64).data;
  const palette = paletteOf(data);
  return {background:palette[0] || 'oklch(.32 0 0)', dark:true, palette, mesh:meshOf(data)};
}

function measureOnce(url: string): Promise<ArtworkColor> {
  const existing = pending.get(url);
  if (existing) return existing;
  const task = measure(url).then((color) => {
    writeCached(url, color);
    return color;
  }).finally(() => pending.delete(url));
  pending.set(url, task);
  return task;
}

export function useArtworkColor(url?: string | null) {
  return useQuery({
    queryKey: ['palette-v10',url && colorKey(url)],
    enabled: !!url,
    initialData: () => url ? readCached(url) ?? undefined : undefined,
    queryFn: () => measureOnce(url!),
    staleTime: Infinity,
  }).data;
}

export function prewarmArtworkColor(url: string | null | undefined) {
  if (!url || readCached(url)) return;
  void measureOnce(url).catch(() => undefined);
}
