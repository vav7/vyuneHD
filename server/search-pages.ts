import { stripFilmPackaging } from './match.ts';
import { randomUUID } from 'node:crypto';
import { TTLCache } from './cache.ts';
import { providerRef, recordingStore } from './recordings.ts';
import { searchKey } from './search-intent.ts';

type Row = {
  kind: string;
  track?: {id:string; source?:string; recordingId?:string; title:string; artists?:string[]; artistIds?:string[]; isVideo?:boolean};
  item?: {id:string; kind:string; subtitle?:string; title:string};
  section?:string; correction?:string;
};
type Page = {rows:Row[]; continuation?:string|null; partial?:boolean; stale?:boolean};
type Cursor = {query:string; filter:string; page:Page; seen:Row[]; size:number; tokens:string[]};
const cursors = new TTLCache<Cursor>({max:500, ttl:15*60_000});

function key({track:t,item}:Row) {
  if (item) return item.kind + ':' + item.id;
  if (t.isVideo) return 'video:' + t.id;
  // A detail lookup may have joined or split aliases since page one.
  const ref = t.recordingId && t.source && providerRef(t.source,'track',t.id);
  const current = ref && recordingStore().lookup(ref);
  return 'song:' + (current || t.recordingId || t.source + ':' + t.id);
}

export function uniqueRows(rows:Row[], prior:Row[] = []) {
  const seen = new Set(prior.map(key));
  return rows.filter(row => {
    const id = key(row);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function paginate(page:Page, query:string, filter:string, size=40, prior:Row[]=[], tokens:string[]=[]):Page {
  const unique = uniqueRows(page.rows, prior);
  const rows = unique.slice(0,size);
  let continuation:string|null = null;
  if (unique.length > size || page.continuation) {
    continuation = 'ytm-search-v2:en-'+(process.env.YT_LOCATION || 'US')+':'+randomUUID();
    cursors.set(continuation,{query,filter,size,tokens,seen:[...prior,...rows],
      page:{...page,rows:unique.slice(size)}});
  }
  return {...page,rows,continuation};
}

export async function continuePage(token:string, query:string, filter:string,
  fetchMore?:(token:string,filter:string,query:string)=>Promise<Page|null>):Promise<Page|null|undefined> {
  const cursor = cursors.get(token);
  if (!cursor || cursor.query !== query || cursor.filter !== filter) return undefined;
  let page = cursor.page;
  const tokens = [...cursor.tokens];
  for (let attempt=0; !page.rows.length && page.continuation; attempt++) {
    if (!fetchMore) return undefined;
    if (attempt===3 || tokens.length>=50 || tokens.includes(page.continuation)) return {rows:[],continuation:null};
    tokens.push(page.continuation);
    page = await fetchMore(page.continuation,filter,query);
    if (!page) return null;
    page = {...page, rows:uniqueRows(page.rows,cursor.seen),
      continuation:tokens.includes(page.continuation) ? null : page.continuation};
  }
  return paginate(page,query,filter,cursor.size,cursor.seen,tokens);
}

export function dropdown(page:Page, query:string) {
  const ranked = uniqueRows(page.rows);
  const rows = ranked.slice(0,4);
  const firstSong = ranked.find(row => row.track);
  if (firstSong && !rows.includes(firstSong)) rows[3] = firstSong;
  const seen = new Set([searchKey(query)]);
  for (const {item,track} of rows) {
    const title = item?.title || track.title;
    seen.add(searchKey(title));
    seen.add(searchKey(stripFilmPackaging(title)));
    for (const artist of track?.artists || []) {
      seen.add(searchKey(title+' '+artist));
      seen.add(searchKey(artist+' '+title));
    }
  }
  const items:string[] = [];
  const correction = ranked.find(row => row.correction)?.correction;
  if (correction && !seen.has(searchKey(correction))) {
    items.push(correction);
    seen.add(searchKey(correction));
  }
  // Text completions help incomplete queries. Once the title is complete,
  // avoid filling the dropdown with increasingly long alternate titles.
  const complete = rows.some(row => row.track &&
    searchKey(stripFilmPackaging(row.track.title)) === searchKey(query));
  for (const row of ranked) {
    if (complete) break;
    if (rows.includes(row) || row.section) continue;
    const {item,track} = row;
    const title = item?.title || track.title;
    const normalized = searchKey(stripFilmPackaging(title));
    if (!normalized || seen.has(normalized) || !normalized.startsWith(searchKey(query))) continue;
    items.push(title);
    seen.add(normalized);
    if (items.length === 4) break;
  }
  return {rows,items,partial:page.partial,stale:page.stale};
}
