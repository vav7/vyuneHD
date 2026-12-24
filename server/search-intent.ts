import { cleanSearchQuery, parseTitle } from './match.ts';

export const searchKey = (text: unknown) => String(text ?? '').normalize('NFKC')
  .toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

const versions = /\b(?:remix(?:es)?|rmx|live|acoustic|unplugged|karaoke|instrumental|slowed|reverb|sped up|speed up|nightcore|trailer|afro (?:mix|house)|reimagined|vocals? only|mash ?up|bootleg|cover|radio edit|edit|reprise|extended|rework|demo|eclipsa|lo ?fi|8d|remaster(?:ed)?|clean|explicit)\b/g;
const markers = (key: string) => (key.match(versions) || []).map(word =>
  word.replace(/^(?:remixes|rmx)$/, 'remix').replace(/^remastered$/, 'remaster').replace(/ /g, ''));

export function parseSearchIntent(query: string) {
  // Preserve film context, which cleanSearchQuery ordinarily removes for audio lookup.
  const term = cleanSearchQuery(query.replace(/[(\[]\s*from\s+([^\])]+)[)\]]/gi, ' $1 '));
  const key = searchKey(term);
  return { term, key, tokens: [...new Set(key.split(' ').filter(Boolean))], versions: versionMarkers(term, "", "") };
}

export type SearchIntent = ReturnType<typeof parseSearchIntent>;

export function versionMarkers(title: string, edition: string, album: string) {
  // Don't interpret every lexical "live" (e.g. Live Forever) as a concert.
  const key = searchKey(title);
  const tagged = [...parseTitle(title).versions, ...parseTitle(album).versions].join(' ');
  const text = [tagged, edition, key.replace(/^live\b(?! at | from )/, ''), album].join(' ');
  const set = new Set(markers(searchKey(text)));
  if (!/\blive(?:$| at\b| from\b| version\b| in concert\b)/.test(key) &&
      !/\blive\b/.test(searchKey(tagged + ' ' + (edition || ''))) &&
      !/\blive(?:$| at\b| from\b| in concert\b)/.test(searchKey(album))) set.delete('live');
  return set;
}

const synthetic = /\b(?:a ?i (?:soundtrack|generated|voice|singing|cover|version|remake|remix|vocals?|song|clone|music)|cover (?:by )?a ?i|voice clone|suno ai|udio ai)\b/;
const spam = /\b(?:free mp3 download|download free mp3|subscribe to my channel|link in (?:bio|description)|telegram me|buy (?:views|subscribers)|fan (?:made|edit|upload)|reaction|latest viral song|status video|shorts)\b/;

export function safeSearchMetadata(intent: SearchIntent, ...fields: unknown[]) {
  return fields.every(value => {
    const key = searchKey(value);
    return !spam.test(key) && (!synthetic.test(key) || /\b(?:ai|a i|suno|udio|voice clone)\b/.test(intent.key));
  });
}
