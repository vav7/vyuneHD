/* match.test.mjs — unit tests for recording & official MV matching. */
import assert from 'node:assert/strict';
import {
  best, ranked, score, queries, searchableTitle, parseTitle, romajiOf, sharesArtist,
  hasConflictingAlbums, uniquelyMostCreditedCloseMatch, isSevereMismatch, secondsOf,
  bestOfficialAudioForVideo, withinSeconds, toMatchCandidate, areSequelClash,
  cleanSearchQuery, extractRequiredFeatures,
} from '../server/match.ts';
import { pickBestMusicVideo } from '../server/yt.ts';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };
const T = (title, artist = '', durationSec = null, album = null, isExplicit = null, isVideo = false) =>
  ({ title, artist, durationSec, album, isExplicit, isVideo });

test('title packaging & version markers', () => {
  assert.equal(searchableTitle('Track Name Full Song'), 'track name');
  assert.equal(searchableTitle('Track Name (From "Film")'), 'track name');
  assert.equal(searchableTitle('Track Name Instrumental'), 'track name instrumental');
  const cand = T('Track Name', 'Artist A, Artist B', 264, 'Film');
  assert.equal(best([cand], T('Track Name (From "Film")', 'Artist A', 264)), cand);
});

test('version & twin refusals (live, karaoke, instrumental)', () => {
  assert.equal(score(T('Song (Live at Arena)', 'X', 200), T('Song', 'X', 200)), null);
  assert.equal(score(T('Song', 'X', 200), T('Song (Live at Arena)', 'X', 200)), null);
  assert.equal(score(T('Song (Karaoke)', 'X', 200), T('Song', 'X', 200)), null);
  assert.equal(score(T('Song', 'X', 200, 'Song (Instrumental Edition)'), T('Song', 'X', 200, 'Song')), null);
  assert.ok(score(T('Song (Album Version)', 'X', 200), T('Song', 'X', 200)) != null);
  assert.equal(score(T('Song (Radio Edit)', 'X', 200), T('Song', 'X', 200)), null);
});

test('credit mismatch survives exact runtime', () => {
  const target = T('Song', 'Singer A', 233);
  assert.equal(score(T('Song', 'Composer B', 233), target), null);
  assert.equal(score(T('Song (Remix)', 'Composer B', 233), target), null);
  assert.equal(score(T('Song', 'Cover Band', 90), target), null);
  assert.equal(score(T('Song', 'Someone Else'), T('Song', 'Singer A')), null);

  const credited = T('Song', 'Singer A', 201);
  const vouched = T('Song', 'Composer B', 200);
  assert.equal(ranked([vouched, credited], T('Song', 'Singer A', 200))[0], credited);
});

test('video-to-audio matching rules', () => {
  const video = T('Song (Official Video)', 'Artist A', 211, null, null, true);
  assert.equal(score(T('Song', 'Other Singer', 210), video), null);
  assert.ok(score(T('Song', 'Artist A', 260), video) != null);

  const single = T('Song', 'Artist A', 195, 'Debut Album');
  const live = T('Song (Live)', 'Artist A', 240);
  const cover = T('Song', 'Tribute Band', 195);
  assert.equal(bestOfficialAudioForVideo([live, cover, single], video), null);
});

test('duration semantics & bounds', () => {
  assert.equal(score(T('Song', 'X', 600), T('Song', 'X', 200)), null);
  assert.ok(score(T('Song', 'X', 210), T('Song', 'X', 200)) != null);
  const drifted = score(T('Song', 'X', 231), T('Song', 'X', 200));
  assert.equal(drifted, null);
  assert.equal(score(T('Song', 'Other', 210), T('Song', 'Real', 200)), null);
  assert.equal(score(T('Song', 'Other', 201), T('Song', 'Real', 200)), null);
  assert.ok(isSevereMismatch(302, 209));
  assert.ok(!isSevereMismatch(302, 300));
  assert.equal(secondsOf('3:45'), 225);
  assert.equal(secondsOf('1:02:03'), 3723);
  assert.equal(secondsOf('nonsense'), null);
  assert.ok(!withinSeconds(T('Song', 'X'), T('Song', 'X', 200), 2));
  assert.ok(withinSeconds(T('Song', 'X', 201), T('Song', 'X', 200), 2));
});

test('artist credits, explicit flag & album disambiguation', () => {
  assert.ok(sharesArtist('Artist A', 'Artist A, Artist B'));
  assert.ok(!sharesArtist('Queen', 'Queensrÿche'));
  assert.ok(sharesArtist('A. R. Rahman', 'AR Rahman'));
  assert.ok(score(T('Song', '', 200), T('Song', 'X', 200)) != null);

  assert.equal(score(T('Song', 'X', 200, null, false), T('Song', 'X', 200, null, true)), null);
  assert.ok(score(T('Song', 'X', 200, null, true), T('Song', 'X', 200, null, true)) != null);

  const target = T('Song', 'Artist A', 211);
  const a = T('Song', 'Artist A', 210, 'Studio Album');
  const b = T('Song', 'Artist A', 212, 'Compilation');
  assert.ok(hasConflictingAlbums([a, b], target));
  assert.equal(uniquelyMostCreditedCloseMatch([a, b], target), null);
  const fuller = T('Song', 'Artist A, Artist B', 211, 'Studio Album');
  assert.equal(uniquelyMostCreditedCloseMatch([fuller, b], target), fuller);
  assert.equal(ranked([T('Song', 'X', 201, 'Greatest Hits'), T('Song', 'X', 205, 'Album One')], T('Song', 'X', 200, 'Album One'))[0].album, 'Album One');
});

test('scripts, romaji & query sanitization', () => {
  assert.equal(romajiOf('コイコガレ'), 'koikogare');
  assert.ok(score(T('Koi Kogare', 'Artist', 250), T('コイコガレ', 'Artist', 250)) != null);
  assert.ok(queries(T('コイコガレ', 'Artist')).includes('koikogare'));
  assert.equal(parseTitle('紅蓮華 - LiSA', 'LiSA').core, '紅蓮華');
  assert.ok(parseTitle('मैं हूँ हीरो').core.length > 0);
  const qs = queries(T('Track Name (From "Film") [Official Video]', 'Artist A, Artist B'));
  assert.equal(qs[0], 'track name artist a');
  assert.equal(qs[1], 'track name');
});

test('official MV picker filters spoofed channels, montage/lyrics & album sequels', () => {
  const v = (id, title, author, dur = 210, isArtist = false) => ({
    id,
    title: { text: title },
    author: { name: author, is_verified_artist: isArtist },
    duration: { seconds: dur },
  });

  const official = v('off1', 'Artist A - Track Name (Official Music Video)', 'ArtistAVEVO', 215);
  const spoof = v('bad1', 'Artist A - Track Name (Official Video) -VEVO', 'YouTube VeVo', 215);
  const montage = v('bad2', 'Artist A - Track Name (Montage)', 'ArtistAVEVO', 215);
  const lyrics = v('bad3', 'Artist A - Track Name (Lyrics)', 'Lyrics Channel', 210);
  const picked = pickBestMusicVideo([spoof, montage, lyrics, official], {
    cleanTitle: 'Track Name',
    cleanArtist: 'Artist A',
    album: 'Album 2',
    targetDuration: 210,
  });
  assert.equal(picked?.id, 'off1');

  const numArtistMv = v('off2', '2 Artist - Night Drive (Official Music Video)', '2 Artist', 200, true);
  assert.equal(pickBestMusicVideo([numArtistMv], {
    cleanTitle: 'Night Drive',
    cleanArtist: '2 Artist',
    album: 'Debut',
    targetDuration: 205,
  })?.id, 'off2');
});

test('Stage 1 regressions: "with" in titles, remaster years, explicit tags, toMatchCandidate', () => {
  // "With" inside a song title must not be stripped as a feat. credit
  assert.equal(parseTitle('With You', 'Artist A').core, 'withyou');
  assert.equal(parseTitle('Die With A Smile', 'Lady Gaga, Bruno Mars').core, 'diewithasmile');
  assert.ok(score(T('Die With A Smile', 'Lady Gaga', 251), T('Die With A Smile', 'Lady Gaga', 251)) != null);
  assert.equal(score(T('Die', 'Lady Gaga', 251), T('Die With A Smile', 'Lady Gaga', 251)), null);

  // 4-digit remaster years and standalone "I" are not sequel clashes
  assert.equal(areSequelClash('Song (2024 Remaster)', 'Song'), false);
  assert.equal(areSequelClash('I Want It That Way', 'Want It That Way'), false);
  assert.equal(areSequelClash('Awarapan 2', 'Awarapan'), true);
  assert.equal(areSequelClash('Part II', 'Part 2'), false);
  assert.equal(areSequelClash('Part II', 'Part 3'), true);

  // Explicit/clean tag inference & tie-breaking
  assert.equal(score(T('WAP (Clean)', 'Cardi B', 187), T('WAP', 'Cardi B', 187, null, true)), null);
  assert.ok(score(T('WAP (Explicit)', 'Cardi B', 187), T('WAP', 'Cardi B', 187, null, true)) != null);
  const cleanCand = T('Song', 'Artist', 200, null, false);
  const expCand = T('Song', 'Artist', 200, null, true);
  assert.equal(ranked([cleanCand, expCand], T('Song', 'Artist', 200, null, null))[0], cleanCand);

  // toMatchCandidate normalizes YT/Saavn track shapes and treats duration=0 as null
  const mapped = toMatchCandidate({ title: 'Track', artists: ['A', 'B'], duration: 0, explicit: true });
  assert.equal(mapped.artist, 'A, B');
  assert.equal(mapped.durationSec, null);
  assert.equal(mapped.isExplicit, true);
});

test('Stage 4 regressions: MV picker rejects multi-keyword banned titles, teasers & AI/nightcore', () => {
  const v = (id, title, author, dur = 210, isArtist = false) => ({
    id,
    title: { text: title },
    author: { name: author, is_verified_artist: isArtist },
    duration: { seconds: dur },
  });

  // Song title contains "Live", video title also has "Lyric Video" -> must still be rejected
  const lyricTrap = v('bad_lyric', "Live While We're Young (Official Lyric Video)", 'OneDirectionVEVO', 200);
  const officialLiveTitle = v('ok_mv', "Live While We're Young (Official Video)", 'OneDirectionVEVO', 200);
  assert.equal(
    pickBestMusicVideo([lyricTrap, officialLiveTitle], {
      cleanTitle: "Live While We're Young",
      cleanArtist: 'One Direction',
      targetDuration: 200,
    })?.id,
    'ok_mv',
  );

  // Short teaser (<90s / <35% duration) rejected; 2-min official Bollywood MV cut for a 340s song accepted
  const teaser = v('bad_teaser', 'Song (Official Music Video)', 'ArtistAVEVO', 65);
  assert.equal(
    pickBestMusicVideo([teaser], {
      cleanTitle: 'Song',
      cleanArtist: 'Artist A',
      targetDuration: 200,
    }),
    null,
  );
  const teriOreCut = v(
    'UxtkAJvkdfE',
    'Teri Ore (8K Video) | Singh Is Kinng | Pritam | Rahat Fateh Ali Khan | Shreya Ghoshal',
    'Times Music',
    132,
    true,
  );
  assert.equal(
    pickBestMusicVideo([teriOreCut], {
      cleanTitle: 'Teri Ore',
      cleanArtist: 'Rahat Fateh Ali Khan, Shreya Ghoshal',
      album: 'Singh Is Kinng',
      targetDuration: 340,
    }),
    teriOreCut, // Official short cut is above the 35% minimum.
  );
  assert.equal(
    pickBestMusicVideo([{...teriOreCut,duration:221}], {
      cleanTitle:'Teri Ore',cleanArtist:'Rahat Fateh Ali Khan, Shreya Ghoshal',album:'Singh Is Kinng',targetDuration:340,
    })?.id,'UxtkAJvkdfE',
  );

  // Verified artist channel with artist name in channel
  const verifiedArtistMv = v('ok_oac', 'Track Name (Official Video)', 'Artist A Music Official', 205, true);
  assert.equal(
    pickBestMusicVideo([verifiedArtistMv], {
      cleanTitle: 'Track Name',
      cleanArtist: 'Artist A',
      targetDuration: 200,
    })?.id,
    'ok_oac',
  );

  // Film sequel in "(from "Deadpool 2" ...)" must not trigger sequel clash, and accented artist names match
  const ashesOmv = {
    id: 'CX11yw6YL1w',
    title: 'Ashes (from "Deadpool 2" Motion Picture Soundtrack)',
    channel: 'Céline Dion',
    artists: ['Céline Dion'],
    duration: 234,
    _ytMusicOmv: true,
  };
  const ashesAsl = v('ZFLhIWf3CTQ', 'Céline Dion - Ashes (ASL Video)', 'CelineDionVEVO', 210);
  assert.equal(
    pickBestMusicVideo([ashesAsl, ashesOmv], {
      cleanTitle: 'Ashes',
      cleanArtist: 'Celine Dion',
      album: 'Deadpool 2',
      targetDuration: 200,
    })?.id,
    'CX11yw6YL1w',
  );

  // Official Bollywood film studio channel (Vishesh Films) recognized
  const aadatMv = v('e5LShHAE03A', 'Aadat (Juda Hoke Bhi) | Atif Aslam | Kunal Khemu | Kalyug', 'Vishesh Films', 291, true);
  assert.equal(
    pickBestMusicVideo([aadatMv], {
      cleanTitle: 'Aadat',
      cleanArtist: 'Atif Aslam',
      targetDuration: 260,
    })?.id,
    'e5LShHAE03A',
  );

  // Any verified studio/label channel not in a hardcoded list still wins when title/artist/duration match & no banned keywords
  const unknownStudioMv = v('indie_mv', 'Midnight City | M83', 'Indie Film House', 240, true);
  const indieLyric = v('indie_lyr', 'Midnight City (Lyrics)', 'Indie Film House', 240, true);
  assert.equal(
    pickBestMusicVideo([indieLyric, unknownStudioMv], {
      cleanTitle: 'Midnight City',
      cleanArtist: 'M83',
      targetDuration: 240,
    })?.id,
    'indie_mv',
  );

  // Contractions ("I'm", "Don't", "Can't") must tokenize identically after searchableTitle()
  const khaledOmv = {
    id: 'weeI1G46q0o',
    title: "I'm The One (feat. Justin Bieber, Quavo, Chance the Rapper & Lil Wayne)",
    channel: 'DJ Khaled',
    artists: ['DJ Khaled'],
    duration: 322,
    _ytMusicOmv: true,
  };
  assert.equal(
    pickBestMusicVideo([khaledOmv], {
      cleanTitle: 'im the one',
      cleanArtist: 'DJ Khaled',
      targetDuration: 288,
    })?.id,
    'weeI1G46q0o',
  );

  // Pipe-delimited title: song title must match the primary title segment, not a movie name after `|`
  const wrongMovieFire = v(
    'K7o5Q2gBNF8',
    'Lucky Kabootar - Video Song | Daag The Fire | Sukhwinder Singh | Rajesh Roshan',
    'T-Series Bollywood Classics',
    240,
    true,
  );
  const rightFire = v(
    '8rn8C6A3QQE',
    'Fire - Video Song | Rajesh Roshan | Kites | Hrithik Roshan',
    'T-Series Bollywood Classics',
    219,
    true,
  );
  assert.equal(
    pickBestMusicVideo([wrongMovieFire, rightFire], {
      cleanTitle: 'Fire',
      cleanArtist: 'Rajesh Roshan',
      album: 'Kites',
      targetDuration: 266,
    })?.id,
    '8rn8C6A3QQE',
  );

  // Pipe-delimited album sequel (`| Awarapan 2 |`) must not trigger sequel clash, and "Vocals Only" is rejected
  const vocalsOnly = v('kI1WSZppu4w', 'Yeh Awarapan (Vocals Only)', 'Sony Music India', 299, true);
  const yehAwarapanMv = v(
    'i1xi1n-Sgp8',
    'Yeh Awarapan - Amaal Mallik Version | Awarapan 2 | Emraan Hashmi | Rashmi Virag',
    'Sony Music India and Vishesh Films',
    234,
    true,
  );
  assert.equal(
    pickBestMusicVideo([vocalsOnly, yehAwarapanMv], {
      cleanTitle: 'Yeh Awarapan - Amaal Mallik Version',
      cleanArtist: 'Amaal Mallik',
      album: 'Awarapan 2 (Original Motion Picture Soundtrack)',
      targetDuration: 299,
    })?.id,
    'i1xi1n-Sgp8',
  );

  // An official live cut still requires an explicit live request.
  const siaLiveOfficial = v(
    'YaEG2aWJnZ8',
    'Sia - Unstoppable (Official Video - Live from the Nostalgic For The Present Tour)',
    'Sia',
    227,
    true,
  );
  assert.equal(
    pickBestMusicVideo([siaLiveOfficial], {
      cleanTitle: 'Unstoppable',
      cleanArtist: 'Sia',
      targetDuration: 218,
    })?.id,
    undefined,
  );
  const studioMv = v('studio1', 'Sia - Unstoppable (Official Music Video)', 'Sia', 218, true);
  assert.equal(
    pickBestMusicVideo([siaLiveOfficial, studioMv], {
      cleanTitle: 'Unstoppable',
      cleanArtist: 'Sia',
      targetDuration: 218,
    })?.id,
    'studio1',
  );

  // Generic third-party verified channel's "Official Video - Live" must still be rejected
  const thirdPartyLive = v(
    'bad_live',
    'Sia - Unstoppable (Official Video - Live from Festival)',
    'Random Festival Channel',
    227,
    true,
  );
  assert.equal(
    pickBestMusicVideo([thirdPartyLive], {
      cleanTitle: 'Unstoppable',
      cleanArtist: 'Sia',
      targetDuration: 218,
    }),
    null,
  );

  // YTM OMV on a channel whose name happens to contain a word in BANNED_RE (e.g. "Lyrical Lemonade")
  const godzillaOmv = {
    id: 'r_0JjYUe5jo',
    title: 'Eminem - Godzilla ft. Juice WRLD (Official Music Video)',
    channel: 'Lyrical Lemonade',
    artists: ['Eminem'],
    duration: 266,
    _ytMusicOmv: true,
  };
  assert.equal(
    pickBestMusicVideo([godzillaOmv], {
      cleanTitle: 'Godzilla',
      cleanArtist: 'Eminem',
      targetDuration: 211,
    })?.id,
    'r_0JjYUe5jo',
  );
});

test('official videos respect version words, credits and the absolute duration cap', () => {
  const song = { cleanArtist: 'Adele', cleanTitle: 'Hello', targetDuration: 296 };
  const cover = { title: 'Adele - Hello', channel: 'Conor Maynard', artists: ['Conor Maynard'],
    duration: 387, musicVideoType:'MUSIC_VIDEO_TYPE_OMV' };
  assert.equal(pickBestMusicVideo([cover], song), null);
  for (const word of ['Live','Acoustic','Unplugged','Remix','Cover','Edit','Version']) {
    const v = { title: 'Hello ' + word, channel: 'Adele', duration: 340 };
    assert.equal(pickBestMusicVideo([v], song), null);
    assert.equal(pickBestMusicVideo([v], {...song, cleanTitle: v.title}), v);
    assert.equal(pickBestMusicVideo([v], {...song, album: 'Hello ' + word}), v);
    assert.equal(pickBestMusicVideo([{...v, duration:721}], {...song, cleanTitle:v.title, targetDuration:610}), null);
  }
});

test('cleanSearchQuery & extractRequiredFeatures handle noisy titles cleanly', () => {
  assert.equal(cleanSearchQuery('Kesariya (From "Brahmastra") [Official Video]'), 'Kesariya');
  assert.equal(cleanSearchQuery('Starboy (Remix) - Official Audio | 4K'), 'Starboy (Remix)');
  assert.equal(cleanSearchQuery('Arijit Singh - Tum Hi Ho [Lyrics]'), 'Arijit Singh Tum Hi Ho');
  assert.deepEqual(extractRequiredFeatures('Dracula (feat. JENNIE) [Official Video]'), ['JENNIE']);
  assert.deepEqual(extractRequiredFeatures('Song feat. Artist A & Artist B - Remix'), ['Artist A', 'Artist B']);
  assert.deepEqual(extractRequiredFeatures('Song ft. Artist C | Movie Name'), ['Artist C']);
});

test('Awarapan 2 film-tag & anthology disambiguation + Gehra Hua Eclipsa / multi-artist scoring', () => {
  const awarapan2Target = T(
    'Tera Mera Rishta - New Version',
    'Vishal Mishra',
    356,
    'Awarapan 2 (Original Motion Picture Soundtrack)',
  );
  const awarapan2Saavn = T(
    'Tera Mera Rishta - New Version (From "Awarapan 2")',
    'Vishal Mishra',
    356,
    'Awarapan: The Complete Soundtrack',
  );
  const awarapan1WrongAlbum = T(
    'Tera Mera Rishta - New Version',
    'Vishal Mishra',
    356,
    'Awarapan (Original Motion Picture Soundtrack)',
  );
  assert.notEqual(score(awarapan2Saavn, awarapan2Target), null);
  assert.equal(score(awarapan1WrongAlbum, awarapan2Target), null);

  const gehraTarget = T('Gehra Hua', 'Shashwat Sachdev, Arijit Singh, Irshad Kamil', 362);
  const gehraEclipsa = T('Gehra Hua Eclipsa Audio', 'Shashwat Sachdev, Arijit Singh', 365);
  const gehraMaahi = T('Gehra Hua', 'Maahi, Shashwat Sachdev', 243);
  const gehraArijit = T('Gehra Hua', 'Arijit Singh, Shashwat Sachdev, Irshad Kamil', 362);
  assert.equal(score(gehraEclipsa, gehraTarget), null);
  assert.equal(
    bestOfficialAudioForVideo([gehraMaahi, gehraArijit], { ...gehraTarget, durationSec: 240, isVideo: true }),
    gehraArijit,
  );
});

console.log(`\nmatch.test.mjs: ${passed} test groups passed`);
