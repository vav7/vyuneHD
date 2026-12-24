import { expect, test } from 'bun:test';
import { rankCatalog } from '../server/search-quality.ts';
import { parseSearchIntent } from '../server/search-intent.ts';

const song = (n: number, title: string, extra = {}) => ({
  id: 'dz:' + (82000 + n), source: 'deezer', title, artists: ['Nova'], artistIds: ['dz:811'],
  album: 'Midnight', duration: 200, ...extra,
});
const rank = (q: string, tracks: any[]) => rankCatalog(q, tracks, [], []).filter(r => r.track);

test('requested version reverses studio preference, including release-only metadata', () => {
  const studio = song(1, 'Blinding Lights');
  const remix = song(2, studio.title, { album: 'Blinding Lights (Remix) - Single', rank: 999999 });
  const entries = [remix, studio];
  const trailer = song(43, 'Blinding Lights (From "Ms. Marvel TV Trailer")', {artists:['Geek Music'], artistIds:['dz:844']});
  expect(rank('Blinding Lights', [trailer, studio, remix])[0].track.id).toBe(studio.id);
  expect(rank('Blinding Lights trailer', [trailer, studio, remix])[0].track.id).toBe(trailer.id);
  const namesake = song(13, studio.title, { artists: ['Loi'], artistIds: ['dz:812'] });
  expect(rank(studio.title, [remix, namesake, studio])[0].track.id).toBe(studio.id);
  expect(rank('Blinding Lights', entries).map(r => [r.track.id, r.section])).toEqual([[studio.id, undefined], [remix.id, 'versions']]);
  expect(rank('Blinding Lights remix', entries)[0].track.id).toBe(remix.id);
  expect(rank('Live Forever', [song(3, 'Live Forever')])[0].section).toBeUndefined();
  expect(rank('Nova', [song(4, 'Blue', { edition: 'Live' }), studio])[0].track.id).toBe(studio.id);
});

test('film and artist disambiguate titles, transposition is a hint only', () => {
  const film = song(5, 'Gehra Hua (From "Dhurandhar")', { album: 'Dhurandhar', duration: 362 });
  const other = song(6, 'Gehra Hua', { artists: ['Else'], artistIds: ['dz:812'], rank: 9999999 });
  const typo = song(7, 'Ghera Hua', { duration: 185 });
  expect(parseSearchIntent(film.title).key).toContain('dhurandhar');
  const ep = { ...other, album: 'Gehra Hua - EP' };
  expect(rank('Gehra Hua', [ep, film])[0].track.id).toBe(film.id);
  expect(rank(film.title, [other, film])[0].track.id).toBe(film.id);
  expect(rank('Gehra Hua Else', [film, other])[0].track.id).toBe(other.id);
  const rows = rank('Ghera Hua', [film, typo]);
  expect(rows[0].track.id).toBe(typo.id);
  expect(rows[1].correction).toBe('Gehra Hua');
  expect(rows[0].track.recordingId).not.toBe(rows[1].track.recordingId);
});

test('artist card requires corresponding credit when names collide', () => {
  const cards = ['dz:811', 'dz:814'].map(id => ({ id, title: 'Nova', kind: 'artist' }));
  for (const candidates of [cards, cards.slice().reverse()]) {
    const rows = rankCatalog('Nova', [song(8, 'Run')], candidates, []);
    expect(rows.filter(r => r.item?.kind === 'artist').map(r => r.item.id)).toEqual(['dz:811']);
    expect(rankCatalog('Nova', [], candidates, [])).toEqual([]);
  }
});

test('screen metadata even on exact hits, isolate lyric hints', () => {
  const tracks = [song(9, 'Rain', { album: 'Original AI Soundtrack' }),
    song(10, 'Rain', { artists: ['AI Voice Clone'] }), song(11, 'Fall', { lyricMatch: 'rain' }), song(12, 'Rain'), song(13, 'Rain latest viral song')];
  expect(rank('Rain', tracks).map(r => [r.track.id, r.section])).toEqual([[tracks[3].id, undefined], [tracks[2].id, 'lyrics']]);
});
