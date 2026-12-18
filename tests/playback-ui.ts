import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { toTtml } from '../server/lyrics/toTtml.ts';

const base = process.env.VYUNE_URL || 'http://127.0.0.1:3000';
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args:['--mute-audio','--enable-unsafe-swiftshader']});
const page = await browser.newPage({serviceWorkers:'block',hasTouch:true,viewport:{width:1280,height:800}});
page.setDefaultTimeout(12000);
const faults: string[] = [];
page.on('pageerror', e => faults.push(e.message));
const track = {id:'abcde123456',source:'yt',playlistItem:true,title:'Blue Hour',artists:['Violet Current'],duration:120,
  thumb:'https://lh3.googleusercontent.com/playlist=w640-h360-l90-rj'};
const covers = ['https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg','https://i.ytimg.com/vi/uvwxyz12345/sddefault.jpg'];
const sections = covers.map((thumb,i)=>({title:i?'Live Performances':'Official Music Videos',
  items:[{...track,id:thumb.split('/')[4],playlistItem:false,thumb}]}));
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><radialGradient id="a"><stop stop-color="#68395a"/><stop offset="1" stop-color="#0a1436"/></radialGradient></defs><rect width="640" height="360" fill="url(#a)"/></svg>';
const primary = {source:'fixture',isSynced:true,isWordSynced:true,lines:Array.from({length:30},(_,i)=>({
  timestamp:i*4000,endtime:(i+1)*4000,text:[{text:'Blue ',timestamp:i*4000,endtime:i*4000+1800},{text:'hour '+i,timestamp:i*4000+1800,endtime:i*4000+3950}],isWordSynced:true
}))};
const wav=Buffer.alloc(44+16000*120);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);
wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
const capture = async (name:string) => {
  if (process.env.VYUNE_CAPTURES) await page.screenshot({path:process.env.VYUNE_CAPTURES+'/'+name+'.png'});
};
try {
  await page.addInitScript(()=>Object.defineProperty(navigator,'hardwareConcurrency',{value:8}));
  await page.route('**/fixture.html', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  await page.goto(base + '/fixture.html');
  const film = Buffer.from(await page.evaluate(async ()=>{
    const canvas=document.createElement('canvas');
    canvas.width=640;canvas.height=360;
    const ctx=canvas.getContext('2d')!;
    document.body.append(canvas);
    const stream=canvas.captureStream(24);
    const rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
    const parts: Blob[] = [];
    rec.ondataavailable = event => parts.push(event.data);
    const data=new Promise<number[]>(r=>rec.onstop=async ()=>r(Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()))));
    rec.start(250);
    // Slow software encoders can take longer than the nominal clip to
    // produce their first chunk, especially during concurrent video tests.
    for(let i=0;i<120;i++){
      if (i>=24 && parts.some(part=>part.size>256)) break;
      const gradient=ctx.createLinearGradient(i*9,0,640,360);
      gradient.addColorStop(0,'#25102b');gradient.addColorStop(1,'#1b5374');
      ctx.fillStyle=gradient;ctx.fillRect(0,0,640,360);
      (stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack).requestFrame();
      await new Promise(r=>setTimeout(r,52));
    }
    rec.stop();const bytes=await data;stream.getTracks().forEach(t=>t.stop());return bytes;
  }));
  assert(film.length>256,'Chrome did not record the fixture frames');
  await page.route('**/*', route=>{
    const url=new URL(route.request().url()), p=url.pathname;
    if (p==='/fixture.wav') return route.fulfill({body:wav,contentType:'audio/wav'});
    if (url.hostname.endsWith('ytimg.com') || url.hostname.endsWith('googleusercontent.com') || p==='/api/img')
      return route.fulfill({body:svg,contentType:'image/svg+xml',headers:{'Access-Control-Allow-Origin':'*'}});
    if (p==='/api/artist') return route.fulfill({json:{id:'UCfixture',name:'Violet Current',thumb:track.thumb,topSongs:[track],sections}});
    if (p==='/api/apple-artist') return route.fulfill({json:{wide:track.thumb,wideMotion:'data:video/webm;base64,'+film.toString('base64')}});
    if (p==='/api/playlist') return route.fulfill({json:{id:'PLfixture',title:'Global',thumb:track.thumb,tracks:[track]}});
    if (p==='/api/lyrics') return route.fulfill({json:{status:'ok',primary,ttml:toTtml(primary)}});
    if (p==='/api/stream'||p.startsWith('/api/audio/warm/')) return route.fulfill({json:{source:'yt',url:base+'/fixture.wav'}});
    if (p.startsWith('/api/')) return route.fulfill({json:{}});
    return route.continue();
  });
  await page.goto(base+'/artist/UCfixture');
  const hero=page.locator('#artist-plane video[data-ready]');
  await hero.waitFor();
  await page.waitForTimeout(800);
  const heroBox=await hero.boundingBox();
  console.log('Motion bounds',heroBox);
  assert(heroBox && heroBox.x===0 && heroBox.width===1280 && heroBox.height===800);
  assert.deepEqual(await page.locator('[data-video=true] .lockup-frame img').evaluateAll(els=>els.map(e=>e.getAttribute('src'))),covers);
  assert.deepEqual(await page.locator('.artist-actions button').evaluateAll(nodes => nodes.map(n=>n.getAttribute('aria-label'))),
    ['Artist information','Play','Favorite']);
  await capture('artist');
  assert.equal(await hero.evaluate(el=>el.parentElement?.parentElement?.className),'mc-frame');
  const scroller=page.locator('#scrollable-page');
  await scroller.evaluate(el=>el.scrollTop=400);
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#artist-plane').evaluate(el=>el.style.opacity),'0.5');
  await scroller.evaluate(el=>el.scrollTop=0);
  await page.addInitScript(()=>{
    const times:number[]=[]; const tasks:number[]=[];
    new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>e.duration))).observe({type:'longtask'});
    let previous=performance.now();
    const frame=(t:number)=>{times.push(t-previous);previous=t;requestAnimationFrame(frame)};
    requestAnimationFrame(frame);
    Object.assign(window,{times,tasks});
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();
  await page.locator('#artist-plane img').waitFor();
  assert.equal(await page.locator('#artist-plane video').count(),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.reload();
  await hero.waitFor();
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(500);
  const mobileBox=await hero.boundingBox();
  console.log('Mobile motion bounds',mobileBox);
  await capture('mobile');
  assert(mobileBox && mobileBox.x===0 && mobileBox.y===0 && mobileBox.width===390 && mobileBox.height===844);
  await page.setViewportSize({width:1280,height:800});
  await page.evaluate(()=>{
    history.pushState({},'', '/playlist/PLfixture');window.dispatchEvent(new Event('vy-route'));
  });
  await page.locator('.vy-detail').waitFor();
  await page.waitForTimeout(400);
  const row=page.locator('.track-row .vy-cover img').first();
  assert.equal(await row.getAttribute('src'),track.thumb);
  await page.locator('.play-row').first().click();
  await page.waitForFunction(()=>window.__mcAudio.currentTime>.2);
  assert.equal(await page.locator('.mini-credit img').getAttribute('src'),track.thumb);
  const credits = page.locator('.mini-meta .credit-window');
  await credits.evaluate(node => { node.style.width = '35px'; });
  await page.waitForFunction(() => document.querySelector('.credit-window')?.getAttribute('data-scroll') === 'true');
  assert.equal(await credits.locator('.track-credits').evaluate(node => getComputedStyle(node).animationName), 'credit-slide');
  await credits.evaluate(node => { node.style.width = ''; });
  await page.locator('.vy-player [aria-label="Queue"]').click();
  await page.waitForTimeout(380);
  await capture('queue');
  assert.deepEqual(await page.locator('.vy-nav,.vy-panel').evaluateAll(els=>els.map(el=>getComputedStyle(el).backgroundColor)),['rgba(18, 17, 24, 0.28)','rgba(18, 17, 24, 0.28)']);
  await page.locator('[aria-label="Close panel"]').click();
  await page.locator('.track-row .vy-more').first().click();
  await page.getByRole('menu').first().waitFor();
  await capture('menu');
  await page.keyboard.press('Escape');
  await page.locator('.vy-tabs a[href="/favorites"]').click();
  await page.locator('.vy-tabs a[href="/search"]').click();
  await page.goBack();
  await page.goBack();
  await page.locator('.vy-detail').waitFor();
  await page.waitForTimeout(350);
  assert(await page.evaluate(()=>window.__mcAudio.currentTime>.25 && !window.__mcAudio.paused));

  await page.locator('[aria-label="Open full screen player"]').click();
  await page.locator('.view-toggle').getByText('Lyrics',{exact:true}).click();
  await page.locator('.vy-full .ambient canvas[data-ready]').waitFor();
  await page.locator('.vy-full[data-idle=true][data-view=lyrics]').waitFor();
  await page.waitForTimeout(450);
  await capture('idle');
  const controls=page.locator('.vy-full > header, .vy-full .stage-controls');
  assert.deepEqual(await controls.evaluateAll(els=>els.map(e=>getComputedStyle(e).opacity)),['0','0']);
  const clock=await page.evaluate(()=>window.__mcAudio.currentTime);
  for(const [width,height] of [[1440,900],[1024,768],[768,540],[390,844],[320,700]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(400);
    const poster=await page.locator('.vy-full .vy-poster').boundingBox();
    assert(poster && poster.y>=0 && poster.height>0 && poster.y+poster.height<=height,JSON.stringify(poster));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const bounds=await page.locator('am-lyrics').boundingBox();
    console.log(width,bounds);
    assert(bounds && bounds.height>120);
    await capture('idle-'+width);
    assert(await page.locator('am-lyrics .lyrics-line:not(.lyrics-footer)').evaluateAll(lines =>
      lines.some(line => {
        const r=line.getBoundingClientRect();
        return r.height>0 && r.top>=0 && r.bottom<innerHeight && r.left<innerWidth;
      })));

  }
  assert(await page.evaluate(()=>window.__mcAudio.currentTime)>clock);
  await page.touchscreen.tap(26,32);
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.vy-full[data-view=lyrics][data-idle=false]').count(),1,'wake tap must not minimize');
  await page.locator('.vy-full[data-idle=true]').waitFor();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(220);
  assert.deepEqual(await controls.evaluateAll(els=>els.map(e=>getComputedStyle(e).opacity)),['1','1']);
  await page.setViewportSize({width:1440,height:900});
  await page.locator('.view-toggle').getByText('Art',{exact:true}).click();
  await page.waitForTimeout(600);
  await capture('art');
  await page.locator('[aria-label="Minimize player"]').click();
  await page.waitForTimeout(600);
  await capture('playlist');
  await page.evaluate(() => document.documentElement.dataset.vyTheme='light');
  await page.waitForTimeout(500);
  await capture('light');
  assert.equal(await page.locator('.mini-credit .credit-links, .mini-credit small').first()
    .evaluate(el=>getComputedStyle(el).color), 'rgba(0, 0, 0, 0.6)');
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('navigation').length),1);
  console.log(await page.evaluate(()=>{
    const {times,tasks}=window as any;times.sort((a:number,b:number)=>a-b);
    return {samples:times.length,median:times[Math.floor(times.length*.5)],p95:times[Math.floor(times.length*.95)],over25:times.filter((n:number)=>n>25).length,longTasks:tasks.length};
  }));
  assert.deepEqual(faults,[]);
  console.log('Artist motion, exact thumbnails, lyrics idle, keyboard wake and navigation passed');
} catch (error) {
  console.error(faults);await capture('error');throw error;
} finally {await browser.close()}
