import { DOMParser } from '@xmldom/xmldom';
import { makeLine, syl } from '../model.js';
import { parseLrc } from '../parse/lrc.js';
const xml = (raw) => new DOMParser().parseFromString(raw, 'application/xml');
const value = (el, tag) => el.getElementsByTagName(tag)[0]?.textContent || '';
export function wsy(raw) {
  return Array.from(xml(raw).getElementsByTagName('line')).flatMap((row) => {
    const text = Array.from(row.getElementsByTagName('word'))
      .map((w) => syl(value(w, 'wordstring'), +value(w, 'starttime'), +value(w, 'endtime'), { part: true }))
      .filter((w) => w.endtime > w.timestamp);
    return text.length
      ? [makeLine({ text, timestamp: text[0].timestamp, endtime: text.at(-1).endtime, isWordSynced: true })]
      : [];
  });
}
export default {
  id: 'petitlyrics',
  label: 'PetitLyrics',
  async run(ctx, io) {
    for (const lyricsType of ['3', '2']) {
      const body = new URLSearchParams({
        lyricsType,
        key_artist: (ctx.primaryArtist || ctx.artist),
        key_title: ctx.title,
        terminalType: '10',
        clientAppId: 'p1110417',
      });
      const data = await io.text('https://p0.petitlyrics.com/api/GetPetitLyricsData.php', { body });
      if (!data) continue;
      const raw = Buffer.from(value(xml(data), 'lyricsData'), 'base64').toString();
      if (!raw) continue;
      const lines = lyricsType === '3' ? wsy(raw) : parseLrc(raw);
      if (lines.length) return { lines };
    }
    return null;
  },
};
