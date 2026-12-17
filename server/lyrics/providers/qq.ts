import { decryptQrc } from 'qrc-decoder';
import { parseQrc } from '../parse/karaoke.ts';
import { parseLrc } from '../parse/lrc.ts';
import { isThisSong } from '../verify.ts';
export default {
  id: 'qq',
  label: 'QQ Music',
  async run(ctx, io) {
    const headers = { Referer: 'https://y.qq.com/' };
    const call = async (module, method, param) =>
      (
        await io.json(
          'https://u.y.qq.com/cgi-bin/musicu.fcg?data=' +
            encodeURIComponent(JSON.stringify({ req: { module, method, param } })),
          { headers },
        )
      )?.req?.data;
    const data = await call('music.search.SearchCgiService', 'DoSearchForQQMusicDesktop', {
      query: ctx.title + ' ' + (ctx.primaryArtist || ctx.artist),
      num_per_page: 10,
      page_num: 1,
      search_type: 0,
    });
    const song = data?.body?.song?.list?.find((s) =>
      isThisSong(
        { title: s.name, artist: s.singer.map((a) => a.name).join(', '), durationSec: s.interval },
        ctx,
      ),
    );
    if (!song) return null;
    const result = await call('music.musichallSong.PlayLyricInfo', 'GetPlayLyricInfo', {
      songID: song.id,
      songMID: song.mid,
      qrc: 1,
      qrc_t: 0,
      trans: 0,
      roma: 0,
      crypt: 0,
    });
    const raw = result?.lyric || '';
    let body = raw.startsWith('<') || raw.startsWith('[') ? raw : Buffer.from(raw, 'base64').toString();
    if (/^[0-9a-f]+$/i.test(raw))
      try {
        body = decryptQrc(raw);
      } catch {}
    const words = parseQrc(body);
    if (words.lines?.length) return words;
    const lrc = await io.json(
      'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?format=json&nobase64=1&songmid=' +
        encodeURIComponent(song.mid),
      { headers },
    );
    const lines = parseLrc(lrc?.lyric || '');
    return lines.length ? { lines } : null;
  },
};
