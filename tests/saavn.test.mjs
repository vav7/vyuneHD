/* saavn.test.mjs — unit tests for JioSaavn candidate matching, explicitness & album conflict safety. */
import assert from 'node:assert/strict';
import { evaluateSaavnCandidates } from '../server/saavn.ts';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };

const sv = (id, title, artists, duration, album, explicit = false) => ({
  id,
  source: 'saavn',
  title,
  artists,
  duration,
  album,
  explicit,
  streamUrl: `https://aac.saavncdn.com/${id}_320.mp4`,
});

test('enforces explicit flag and refuses clean substitution', () => {
  const clean = sv('c1', 'Starboy', ['The Weeknd'], 230, 'Starboy', false);
  const exp = sv('e1', 'Starboy', ['The Weeknd'], 230, 'Starboy', true);

  assert.equal(
    evaluateSaavnCandidates([clean, exp], { title: 'Starboy', artist: 'The Weeknd', durationSec: 230, isExplicit: true })?.id,
    'e1',
  );
  assert.equal(
    evaluateSaavnCandidates([clean], { title: 'Starboy', artist: 'The Weeknd', durationSec: 230, isExplicit: true }),
    null,
  );
  assert.equal(
    evaluateSaavnCandidates([exp], { title: 'Starboy', artist: 'The Weeknd', durationSec: 230, isExplicit: false }),
    null,
  );
});

test('conservatively rejects ambiguous conflicting albums when no exact runtime or unique credit resolves them', () => {
  const albA = sv('a1', 'Tum Hi Ho', ['Arijit Singh'], 266, 'Album One');
  const albB = sv('a2', 'Tum Hi Ho', ['Arijit Singh'], 268, 'Album Two');
  // Target duration 261 is >2s away from both (266 and 268), so neither is exact and albums conflict
  assert.equal(
    evaluateSaavnCandidates([albA, albB], { title: 'Tum Hi Ho', artist: 'Arijit Singh', durationSec: 261 }),
    null,
  );
  // When target names the album, it resolves cleanly
  assert.equal(
    evaluateSaavnCandidates([albA, albB], { title: 'Tum Hi Ho', artist: 'Arijit Singh', album: 'Album Two', durationSec: 263 })?.id,
    'a2',
  );
});

test('preserves featured-artist requirement', () => {
  const solo = sv('s1', 'Dracula', ['Tame Impala'], 200, 'Dracula');
  const feat = sv('f1', 'Dracula (feat. JENNIE)', ['Tame Impala', 'JENNIE'], 200, 'Dracula');
  assert.equal(
    evaluateSaavnCandidates([solo, feat], {
      title: 'Dracula (feat. JENNIE)',
      artist: 'Tame Impala, JENNIE',
      durationSec: 200,
      requiredArtists: ['JENNIE'],
    })?.id,
    'f1',
  );
  assert.equal(
    evaluateSaavnCandidates([solo], {
      title: 'Dracula (feat. JENNIE)',
      artist: 'Tame Impala, JENNIE',
      durationSec: 200,
      requiredArtists: ['JENNIE'],
    }),
    null,
  );

  // Exact timing cannot replace a missing named feature.
  const dre = sv('NNaeBxfp', "Fuck Wit Dre Day (And Everybody's Celebratin')", ['Dr. Dre', 'Snoop Dogg', 'Rbx'], 292, 'The Chronic', true);
  assert.equal(
    evaluateSaavnCandidates([dre], {
      title: "Fuck Wit Dre Day (And Everybody's Celebratin') (feat. Jewell)",
      artist: 'Dr. Dre, Snoop Dogg, RBX, Jewell',
      durationSec: 292,
      requiredArtists: ['Jewell'],
    }),
    null,
  );
});

test('Gehra Hua multi-artist video recovery & Awarapan 2 soundtrack resolution', () => {
  const maahi = sv('g1', 'Gehra Hua', ['Maahi', 'Shashwat Sachdev', 'Godswill Mergulhao'], 243, 'Gehra Hua');
  const eclipsa = sv('g2', 'Gehra Hua Eclipsa Audio', ['Arijit Singh', 'Shashwat Sachdev'], 365, 'Dhurandhar');
  const arijit = sv('g3', 'Gehra Hua', ['Arijit Singh', 'Shashwat Sachdev', 'Irshad Kamil'], 362, 'Dhurandhar');
  assert.equal(
    evaluateSaavnCandidates([maahi, eclipsa, arijit], {
      title: 'Gehra Hua',
      artist: 'Shashwat Sachdev, Arijit Singh, Irshad Kamil',
      durationSec: 240,
      isVideo: true,
    })?.id,
    'g3',
  );

  const awarapan2 = sv(
    'aw2',
    'Tera Mera Rishta - New Version (From "Awarapan 2")',
    ['Vishal Mishra'],
    356,
    'Awarapan: The Complete Soundtrack',
  );
  assert.equal(
    evaluateSaavnCandidates([awarapan2], {
      title: 'Tera Mera Rishta - New Version',
      artist: 'Vishal Mishra',
      album: 'Awarapan 2 (Original Motion Picture Soundtrack)',
      durationSec: 356,
    })?.id,
    'aw2',
  );
});

console.log(`\nsaavn.test.mjs: ${passed} test groups passed`);
