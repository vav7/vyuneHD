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
}

const cache = new Map<string, ArtworkColor>();
const pending = new Map<string, Promise<ArtworkColor>>();
const STORAGE_PREFIX = 'vyune-artwork-color-v7:';

/** Every size of one picture is one colour: key on the 64px copy that is measured. */
const colorKey = (url: string) => sizedArtwork(url, 64);

function readCached(rawUrl: string): ArtworkColor | null {
  const url = colorKey(rawUrl);
  const memory = cache.get(url);
  if (memory) return memory;
  try {
    const saved = localStorage.getItem(`${STORAGE_PREFIX}${url}`);
    if (!saved) return null;
    const value = JSON.parse(saved) as { background?: unknown; dark?: unknown; lum?: unknown; palette?: unknown };
    if (typeof value.background !== 'string' || !value.background.startsWith('oklch(') || typeof value.dark !== 'boolean') return null;
    const color = { background: value.background, dark: value.dark, lum: typeof value.lum === 'number' ? value.lum : undefined, palette: Array.isArray(value.palette) ? value.palette.filter((c): c is string => typeof c === 'string') : undefined };
    cache.set(url, color);
    return color;
  } catch {
    return null;
  }
}

function writeCached(rawUrl: string, color: ArtworkColor) {
  const url = colorKey(rawUrl);
  cache.set(url, color);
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
function paletteOf(data: Uint8ClampedArray) {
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
  return chosen.map(({h,weight,light,chroma}) =>
    'oklch('+(.28+.22*light/weight).toFixed(3)+' '+Math.min(.18,Math.max(.075,1.12*chroma/weight)).toFixed(3)+' '+h+')');
}

async function measure(url: string): Promise<ArtworkColor> {
  const image = new Image();
  image.decoding = 'async';
  // Apple artwork supports anonymous CORS. Keep the image proxy as a fallback.
  const source = colorKey(url);
  if (/^https:\/\/[^/]+\.mzstatic\.com\//i.test(source)) {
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
  const palette = paletteOf(context.getImageData(0,0,64,64).data);
  return {background:palette[0] || 'oklch(.32 0 0)', dark:true, palette};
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
    queryKey: ['palette-v7',url && colorKey(url)],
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
