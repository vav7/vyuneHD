import { expect, test } from 'bun:test';
import { dropdown, paginate, continuePage } from '../server/search-pages.ts';

const row = (id: string, title = id) => ({kind:'track', track:{ id, recordingId:id, title, artists:['Nova'] }});
test('rich rows suppress equivalent catalog text, including title and artist', () => {
  const result = dropdown({rows:[row('1','Blue Hour'),row('2'),row('3'),row('4'),
    row('5','blue hour'),row('6','Blue Hour Nova'),row('7','Blues'),row('8','BLUES'),row('9','Blue Hour (From "Nightfall")')]}, 'blue');
  expect(result.rows[0].track.id).toBe('1');
  expect(result.items).toEqual(['Blues']);
  expect(dropdown({rows:[row('1','Blue Hour'),row('2'),row('3'),row('4'),
    row('5','Blue Hour (Extract Version)')]},'Blue Hour').items).toEqual([]);
});
test('dedupe before slicing and bind continuations to the original query and filter', async () => {
  const rows = Array.from({length:43}, (_,i)=>row(String(i)));
  const page = paginate({rows:[rows[0], ...rows, rows[0]], partial:true}, 'blue','songs',40);
  expect(page.rows.length).toBe(40);
  expect(await continuePage(page.continuation,'other','songs')).toBeUndefined();
  expect(await continuePage(page.continuation,'blue','videos')).toBeUndefined();
  const next = await continuePage(page.continuation,'blue','songs');
  expect(next.rows.map(r=>r.track.id)).toEqual(['40','41','42']);
  expect(next.partial).toBe(true);
  expect(next.continuation).toBeNull();
});
test('source token never leaves the server, replay filters prior video IDs', async () => {
  const page = paginate({rows:[row('a')],continuation:'private'}, 'blue','videos');
  expect(page.continuation).not.toBe('private');
  const next = await continuePage(page.continuation,'blue','videos',async token=>{
    expect(token).toBe('private');
    return {rows:[row('a'),row('b')],continuation:null};
  });
  expect(next.rows.map(r=>r.track.id)).toEqual(['b']);
});
