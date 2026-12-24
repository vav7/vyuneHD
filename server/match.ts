/**
 * match.ts — recording-identity matcher: the judgement layer that decides whether
 * one catalogue's track is the same recording as another's.
 *
 * Both failure modes are silent:
 *  - Too loose  → the wrong recording plays under the right title (a cover, a
 *    remix, an hour-long loop) with nothing on screen to say so.
 *  - Too strict → the fallback catalogue is quietly never used, because the
 *    packaging in a YouTube title ("(From \"Satyamev Jayate\")") never meets
 *    the plain row the catalogue files the same audio under.
 *
 * The way out of both is to be explicit about what part of a title carries
 * identity. The title is taken apart into three pieces:
 *  - words:    the title proper. Must agree exactly (core match, romaji-bridged).
 *  - versions: words that mean *a different take* — remix, live, acoustic.
 *              Must agree exactly, in BOTH directions.
 *  - context:  everything else thrown away with the brackets. Never a veto,
 *              only a tie-break.
 * Playback additionally requires recordingEligibility, including original
 * provider fields and explicit performer, edition and runtime evidence.
 *
 * Shapes used here:
 *   target/candidate = { title, artist, durationSec|null, album|null,
 *                        isExplicit|null|undefined, isVideo? }
 */

import { isCompilationAlbum, splitArtists, stripTags } from './normalize.ts';

/* ---------------- vocabulary ---------------- */

const BASE = 100;
const ARTIST_EXACT = 25;
const ARTIST_SHARED = 10;
/** Legacy lyric retrieval tolerance. Never substitutes for a playback credit. */
export const CREDIT_OVERRIDE_SEC = 2;
const DURATION_TIGHT = 40;
const DURATION_LOOSE = 15;
const ALBUM_EXACT = 35;
const EXPLICIT_EXACT = 20;
const CONTEXT_SHARED = 20;
/** Within this many seconds is the same master, allowing for trimmed silence. */
const DURATION_TIGHT_SEC = 3;
/** Past this, two tracks sharing a title are not sharing a recording. */
export const DURATION_LIMIT_SEC = 30;
/** Visual intros/outros can make a video substantially longer than its master. */
export const VIDEO_DURATION_LIMIT_SEC = 90;

const BRACKET_PASSES = 3;
const DASH_PASSES = 3;

const BRACKETED = /[(\[]([^()\[\]]*)[)\]]/g;
const DASH = /\s+[-–—|]+\s+/;
const FEATURING = /\s+(?:feat|ft|featuring)\b.*/;
/** `~` and the wave dash join words in Japanese titles ("真夜中のドア〜stay"). */
const WORD_SPLIT = /[\s.·~〜]+/;
/**
 * Any language's letters, digits AND combining marks — ASCII-only emptied
 * every CJK/Devanagari title, and dropping the marks emptied Devanagari a
 * second time: the vowel signs (matras) are \p{M}, so "हिंदी" stripped down
 * to "हनद" and "तुम हिआ हो" to "तम ह हो". Two spellings of the same word
 * stopped looking alike, and every Hindi title stopped matching anything.
 */
const NON_ALNUM = /[^\p{L}\p{N}\p{M}]/gu;
const LATIN = /[a-z0-9]/;
const LATIN_QUERY_CHARS = /^[a-z0-9 ]+$/;
const CJK_OPEN = /[「『【〈《〔［｛]/g;
const CJK_CLOSE = /[」』】〉》〕］｝]/g;
// Not the katakana middle dot `・`: it sits *inside* a transliterated name
// (ジョン・レノン); splitting there makes two Johns one artist.
const ARTIST_SEPARATORS = /\s*(?:[,&/;·|、，×]|\band\b|\bx\b|\bvs\.?\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b)\s*/;
const CJK_PUNCT_STRIP = /[\s\p{P}\u30FB\uFF5E\u301C\u30FC-]+/gu;

/**
 * What makes a listing a different recording rather than a different listing
 * of the same one. A title carrying one of these on one side only is refused.
 */
const VERSION_WORDS = new Set([
  'remix', 'remixes', 'rmx', 'refix', 'flip', 'bootleg', 'mashup', 'medley',
  'live', 'concert', 'unplugged', 'acoustic', 'instrumental', 'karaoke',
  // A stem is not the song: "Vocals Only", "Acapella", "Backing Track" carry
  // the right title and artist and are not the recording anybody asked for.
  'vocals', 'vocal', 'acapella', 'acappella', 'backing', 'stems', 'stem',
  'cover', 'demo', 'reprise', 'remake', 'rework', 'extended', 'edit',
  'version', 'mix', 'dub', 'vip', 'session', 'sessions',
  'sped', 'slowed', 'reverb', 'nightcore', 'lofi', 'orchestral', 'symphonic',
  // Format / spatial / edit variants that change the audio cut vs studio stereo.
  'eclipsa', 'spatial', 'atmos', 'dolby', '8d', 'bgm', 'reply', 'ringtone', 'jhankar', 'bass', 'boosted',
  // A genre reworking is a different take, not the master.
  'synthwave', 'synth', 'cinematic', 'ambient', 'dubstep', 'spedup', 'sped',
  'reworked', 'reimagined', 'flip', 'bootleg', 'mashup', 'medley',
  'part', 'pt', 'chapter',
  // Non-Latin spellings of the same takes.
  'カバー', 'カラオケ', 'リミックス', 'ライブ', 'アコースティック',
  'インスト', 'バージョン', '歌ってみた', '踊ってみた', '弾いてみた',
  '翻唱', '现场', '混音',
  '커버', '라이브', '리믹스',
]);

/** VERSION_WORDS that are a take even printed bare at the end of a title. */
const TRAILING_TAKES = new Set([
  'instrumental', 'karaoke', 'acapella', 'acappella', 'remix', 'rmx', 'nightcore',
]);

/**
 * Takes whose absence from the audio is the point: a row filed under an album
 * declaring one of these *is* that take even when its own title says nothing.
 */
const NOVOCAL_TAKES = new Set([
  'instrumental', 'karaoke', 'acapella', 'acappella', 'backing', 'stems', 'stem',
]);

/** Asides that read like a version but describe the ordinary release. */
const NEUTRAL_SEGMENTS = new Set([
  'albumversion', 'originalversion', 'originalmix', 'singleversion',
  'stereoversion', 'monoversion',
  'studioversion', 'fullversion', 'standardversion', 'explicitversion',
  'deluxeversion', 'originaltrack',
]);

/** Packaging words, worth nothing as a tie-break because everything has them. */
const NOISE_WORDS = new Set([
  'official', 'video', 'audio', 'lyrics', 'lyric', 'lyrical', 'visualizer',
  'song', 'songs', 'full', 'music', 'the', 'and', 'from', 'feat', 'ft',
  'featuring', 'with', 'new', 'latest', 'free', 'download', 'remaster',
  'remastered', 'explicit', 'clean', 'bonus', 'track', 'deluxe', 'original',
  'album', 'single', 'hd', 'hq', '4k', 'mp3',
]);

const ALBUM_NOISE_WORDS = new Set([
  'album', 'deluxe', 'edition', 'expanded', 'remaster', 'remastered',
  'version', 'explicit', 'clean', 'bonus', 'anniversary',
]);

/** Trailing labels an upload hangs on a title with no brackets to hold them. */
const TRAILING_NOISE = new Set([
  'song', 'songs', 'video', 'audio', 'lyrics', 'lyric', 'lyrical',
  'official', 'full', 'hd', 'hq', '4k', 'mp3', 'ost', 'soundtrack',
]);

/** Dropped from the core so "Jack and Jill" and "Jack & Jill" are one title. */
const JOINING_WORDS = new Set(['and']);

/* ---------------- romaji (Hepburn) ---------------- */

function kanaRow(consonant, kana, vowels = 'aiueo') {
  const m = new Map();
  [...kana].forEach((k, i) => m.set(k, consonant + vowels[i]));
  return m;
}

const KANA_ROMAJI = new Map([
  ...kanaRow('', 'あいうえお'),
  ...kanaRow('k', 'かきくけこ'), ...kanaRow('g', 'がぎぐげご'),
  ...kanaRow('s', 'さしすせそ'), ['し', 'shi'],
  ...kanaRow('z', 'ざじずぜぞ'), ['じ', 'ji'],
  ...kanaRow('t', 'たちてと'), ['ち', 'chi'], ['つ', 'tsu'],
  ...kanaRow('d', 'だぢづでど'), ['ぢ', 'ji'], ['づ', 'zu'],
  ...kanaRow('n', 'なにぬねの'),
  ...kanaRow('h', 'はひふへほ'), ['ふ', 'fu'],
  ...kanaRow('b', 'ばびぶべぼ'), ...kanaRow('p', 'ぱぴぷぺぽ'),
  ...kanaRow('m', 'まみむめも'),
  ['や', 'ya'], ['ゆ', 'yu'], ['よ', 'yo'],
  ...kanaRow('r', 'らりるれろ'),
  ['わ', 'wa'], ['を', 'wo'], ['ん', 'n'],
  ['ゔ', 'vu'],
  ['ぁ', 'a'], ['ぃ', 'i'], ['ぅ', 'u'], ['ぇ', 'e'], ['ぉ', 'o'],
  ['ゃ', 'ya'], ['ゅ', 'yu'], ['ょ', 'yo'], ['ゎ', 'wa'],
  ['ヵ', 'ka'], ['ヶ', 'ke'],
]);
const SMALL_Y = new Map([['ゃ', 'ya'], ['ゅ', 'yu'], ['ょ', 'yo']]);
const SMALL_V = new Map([['ぁ', 'a'], ['ぃ', 'i'], ['ぅ', 'u'], ['ぇ', 'e'], ['ぉ', 'o']]);
const CONS_OVERRIDES = [
  ['shi', 'sh'], ['chi', 'ch'], ['tsu', 'ts'], ['fu', 'f'], ['ji', 'j'], ['zu', 'z'],
];

/**
 * Hepburn transliteration for kana; anything else passes through untouched.
 * Bridges コイコガレ/koikogare — but deliberately not kanji (no algorithmic
 * reading) nor English loans (ドア reads "doa", not "door").
 */
export function romajiOf(text) {
  let out = '';
  let i = 0;
  let geminate = false;
  let lastVowel = null;
  const emit = (roma) => {
    let r = roma;
    if (geminate) {
      geminate = false;
      r = r.startsWith('ch') ? `t${r}`
        : r.startsWith('sh') ? `s${r}`
        : r.startsWith('ts') ? `t${r}`
        : `${r[0]}${r}`;
    }
    out += r;
    const vs = [...r].filter((c) => 'aeiou'.includes(c));
    lastVowel = vs.length ? vs[vs.length - 1] : null;
  };
  while (i < text.length) {
    let c = text[i];
    // half-width katakana → full-width
    if (c >= 'ァ' && c <= 'ヶ') c = String.fromCharCode(c.charCodeAt(0) - 0x60);
    if (c === 'っ') { geminate = true; i++; continue; }
    if (c === 'ー') { if (lastVowel) out += lastVowel; i++; continue; }
    if (c === 'ん') {
      let nc = text[i + 1];
      if (nc && nc >= 'ァ' && nc <= 'ヶ') nc = String.fromCharCode(nc.charCodeAt(0) - 0x60);
      const first = nc ? (KANA_ROMAJI.get(nc) || '')[0] : undefined;
      emit(first === 'b' || first === 'm' || first === 'p' ? 'm' : 'n');
      i++;
      continue;
    }
    const base = KANA_ROMAJI.get(c);
    if (base == null) {
      out += c; lastVowel = null; geminate = false; i++;
      continue;
    }
    let n1 = text[i + 1];
    if (n1 && n1 >= 'ァ' && n1 <= 'ヶ') n1 = String.fromCharCode(n1.charCodeAt(0) - 0x60);
    const small = n1 ? (SMALL_Y.get(n1) || SMALL_V.get(n1)) : undefined;
    if (small) {
      const hit = CONS_OVERRIDES.find(([k]) => base.startsWith(k));
      const cons = hit ? hit[1] : base.slice(0, -1);
      // sh/ch/j already carry the glide: しゃ is "sha", ジャ is "ja".
      const glide = cons === 'sh' || cons === 'ch' || cons === 'j' ? small.replace(/^y/, '') : small;
      emit(cons + glide);
      i += 2;
    } else {
      emit(base);
      i++;
    }
  }
  return out;
}

/* ---------------- Indic (Devanagari) bridge ---------------- */

/**
 * Hindi songs are filed in two scripts: "तुम हिआ हो" and "Tum Hi Ho" are the
 * same recording, but a catalogue holds one of them and the search carries the
 * other, so the exact comparison refuses the pair and the song never matches
 * anything.
 *
 * A full romanisation is ambiguous — Hindi spelling rules would disagree with
 * themselves — but the *consonants* are not. "तुम हिआ हो" and "Tum Hi Ho" carry
 * the same consonants, and so does every other pair of spellings of one word.
 *
 * This can only ever ACCEPT a pair the exact comparison refused; it never
 * decides which candidate wins, and every other gate (version markers, the
 * artist credit, the runtime) still applies on top of it.
 */
const DEVANAGARI_RANGE = /[\u0900-\u097f]/;

/**
 * The Indic scripts, whose words are the filing in their own right (unlike
 * kanji, which is usually a transliteration shape).
 */
const INDIC_WORD =
  /[\u0900-\u097f\u0980-\u09ff\u0a00-\u0a7f\u0a80-\u0aff\u0b00-\u0b7f\u0b80-\u0bff\u0c00-\u0c7f\u0c80-\u0cff\u0d00-\u0d7f\u0d80-\u0dff\u0e00-\u0e7f]/;

/** Devanagari consonants, in the naive Latin spelling a transliteration uses. */
const DEVANAGARI_CONSONANTS = new Map(
  Object.entries({
    क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng',
    च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'ny',
    ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
    त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
    प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
    य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
    ष: 'sh', स: 's', ह: 'h',
    ळ: 'l', क़: 'k', ख़: 'kh', ग़: 'g', ज़: 'z',
    ड़: 'd', ढ़: 'dh', फ़: 'f',
  }),
);

/** The consonants of a Devanagari string, romanised. */
function devanagariConsonants(text) {
  let out = '';
  for (const ch of text) {
    const c = DEVANAGARI_CONSONANTS.get(ch);
    if (c) out += c;
  }
  return out;
}

/**
 * The consonants of a Latin string. The vowels go, and so does `y`: in
 * Hindi transliteration it carries a vowel ("श्री" → "shay" → "sh"), and
 * Devanagari has no y consonant of its own.
 */
function latinConsonants(text) {
  return text.toLowerCase().replace(/[^a-z]/g, '').replace(/[aeiouy]/g, '');
}

/** How much two consonant sets agree, 0..1. */
function consonantAgreement(a, b) {
  const setA = new Set(a.replace(/[^a-z]/g, ''));
  const setB = new Set(b.replace(/[^a-z]/g, ''));
  if (setA.size < 4 || setB.size < 4) return 0;
  let shared = 0;
  for (const c of setA) if (setB.has(c)) shared++;
  return shared / Math.max(setA.size, setB.size);
}

/**
 * Whether two titles are the same words written in Devanagari and Latin.
 * Only one direction of the pair is Indic; two Latin titles are never
 * compared this way.
 */
export function indicBridge(wanted, got) {
  const wDeva = DEVANAGARI_RANGE.test(wanted);
  const gDeva = DEVANAGARI_RANGE.test(got);
  if (wDeva === gDeva) return false;
  const [indic, latin] = wDeva ? [wanted, got] : [got, wanted];
  const a = devanagariConsonants(indic);
  const b = latinConsonants(latin);
  if (a.length < 4 || b.length < 4) return false;
  if (Math.max(a.length, b.length) > 2.2 * Math.min(a.length, b.length)) return false;
  return consonantAgreement(a, b) >= 0.85;
}

/* ---------------- normalization & title parsing ---------------- */

/**
 * NFKC + lowercase: full-width alphanumerics fold to ASCII, CJK brackets fold
 * to ASCII parens so the bracket pass handles 「title」 like (title). CJK
 * letters themselves survive — stripping them kept every non-Latin catalogue
 * out of matching entirely.
 */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(CJK_OPEN, '(')
    .replace(CJK_CLOSE, ')');
}

const wordsOf = (text) =>
  text.split(WORD_SPLIT).map((w) => w.replace(NON_ALNUM, '')).filter(Boolean);

const CJK_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF\uAC00-\uD7AF]/;

/**
 * Files one dropped segment under versions or context. A segment naming a take
 * is identity and is kept; everything else is packaging. NEUTRAL_SEGMENTS are
 * the exceptions that read like takes and aren't ("Album Version").
 */
function classify(segment, versions, context) {
  const words = wordsOf(segment.replace(/[-–—]/g, ' '));
  if (!words.length) return;
  if (NEUTRAL_SEGMENTS.has(words.join(''))) return;
  const marks = words.filter((w) => VERSION_WORDS.has(w));
  if (marks.length) {
    marks.forEach((m) => versions.add(m));
    return;
  }
  words.filter((w) => w.length > 2 && !NOISE_WORDS.has(w)).forEach((w) => context.add(w));
}

/** Whether `text` is nothing but (part of) `artist` — the "Artist - Title" shape. */
function isArtistName(text, artist) {
  if (!artist || !String(artist).trim()) return false;
  const words = wordsOf(text);
  if (!words.length) return false;
  const credited = new Set(wordsOf(normalize(artist)));
  return words.every((w) => credited.has(w));
}

/**
 * Words that actually file the track. A head holding nothing but a take
 * marker ("絆ノ奇跡 -instrumental-") carries no filing.
 *
 * Indic counts, and CJK deliberately does not: a Devanagari head IS the
 * filing ("श्री राम - Indian Classical Music" keeps its own title), while a
 * kanji head is the transliteration shape ("コイコガレ - koikogare"), where
 * the Latin tail is the filing.
 */
export function hasFilingWords(text) {
  return wordsOf(text).some(
    (w) => (LATIN.test(w) || INDIC_WORD.test(w)) && !VERSION_WORDS.has(w) && !NOISE_WORDS.has(w) &&
      !TRAILING_NOISE.has(w) && !JOINING_WORDS.has(w),
  );
}

/**
 * A title split into the part that is the recording's identity and the parts
 * that are the listing's: { words, core, versions:Set, context:Set }.
 */
export function parseTitle(raw, artist = '') {
  const versions = new Set<string>();
  const context = new Set();
  let text = normalize(raw);

  // Bracketed asides, innermost first.
  for (let pass = 0; pass < BRACKET_PASSES; pass++) {
    if (!BRACKETED.test(text)) break;
    BRACKETED.lastIndex = 0;
    text = text.replace(BRACKETED, (_m, inner) => {
      classify(inner, versions, context);
      return ' ';
    });
  }
  // An unbalanced bracket — a title truncated mid-aside — takes the rest of
  // the line with it rather than leaving half an aside in the core.
  const open = [...text].findIndex((c) => c === '(' || c === '[');
  if (open >= 0) {
    classify(text.slice(open), versions, context);
    text = text.slice(0, open);
  }

  // Dash-/pipe-separated tails. The head is normally the title, but the
  // "Artist - Title" upload convention inverts that; a mixed-script head with
  // no filing Latin is the transliteration shape — the Latin tail becomes the
  // identity ("第ゼロ感 - Dai Zero Kan", "コイコガレ - koikogare").
  for (let pass = 0; pass < DASH_PASSES; pass++) {
    const m = DASH.exec(text);
    if (!m) break;
    const head = text.slice(0, m.index);
    const tail = text.slice(m.index + m[0].length);
    if (isArtistName(head, artist)) {
      classify(head, versions, context);
      text = tail;
    } else if (!hasFilingWords(head) && hasFilingWords(tail) && !isArtistName(tail, artist)) {
      // "紅蓮華 - LiSA" is the title and its artist, not a transliteration:
      // the Latin tail only takes over when it isn't just the credit.
      classify(head, versions, context);
      text = tail;
    } else {
      classify(tail, versions, context);
      text = head;
    }
  }

  // A feat. credit belongs to the artist field wherever it is printed.
  text = text.replace(FEATURING, ' ');

  // CJK languages do not use spaces between words: keep the raw character
  // sequence intact (stripping only punctuation and whitespace).
  const containsCJK = CJK_RE.test(text);

  let words = wordsOf(text).filter((w) => !JOINING_WORDS.has(w));
  // "Paniyon Sa Full Song", "Kizuna No Kiseki Instrumental" — trailing labels
  // with no brackets. Never stripped down to nothing: a track really called
  // "Song" keeps its name.
  while (words.length > 1) {
    const last = words[words.length - 1];
    if (TRAILING_NOISE.has(last)) words = words.slice(0, -1);
    else if (TRAILING_TAKES.has(last)) { versions.add(last); words = words.slice(0, -1); }
    else break;
  }

  const core = containsCJK ? text.replace(CJK_PUNCT_STRIP, '') : words.join('');
  return { words, core, versions, context };
}

/** The title with the packaging taken off, version markers kept. */
export function searchableTitle(title, artist = '') {
  const p = parseTitle(title, artist);
  return [...p.words, ...p.versions].join(' ');
}

/** The first credited artist — who a catalogue is most likely to file under. */
export function primaryArtist(artist) {
  return (normalize(artist).split(ARTIST_SEPARATORS)[0] || '').trim();
}

/**
 * Both spellings when a dash joins the same word in two scripts
 * ("コイコガレ - koikogare", either order). Empty unless the two sides
 * transliterate to each other.
 */
export function scriptMates(raw) {
  const text = normalize(raw);
  const m = DASH.exec(text);
  if (!m) return [];
  const head = searchableTitle(text.slice(0, m.index));
  const tail = searchableTitle(text.slice(m.index + m[0].length));
  if (!head || !tail || head === tail) return [];
  if (romajiOf(head) === tail || romajiOf(tail) === head) return [head, tail];
  // "दिल माना - Dil Mana": two spellings of one title, so the catalogue gets
  // asked in the script it files things in.
  if (indicBridge(head, tail)) return [head, tail];
  return [];
}

/**
 * What to put to a source's search box, best query first. The raw title is
 * deliberately *not* one of them: a YouTube title carries the packaging, and
 * handing that verbatim to a catalogue that lists the track plainly is asking
 * it to match on words it has never stored.
 */
export function queries(target) {
  const title = searchableTitle(target.title, target.artist);
  if (!title.trim()) return [];
  const artist = primaryArtist(target.artist);
  const out = artist ? [`${title} ${artist}`, title] : [title];
  // The other script, asked once and without the artist.
  const latin = romajiOf(title).trim();
  const otherScript =
    (latin && latin !== title && LATIN_QUERY_CHARS.test(latin) ? latin : null) ||
    scriptMates(target.title).find((s) => s && s !== title) ||
    null;
  if (otherScript) out.push(otherScript);
  return [...new Set(out)];
}

/* ---------------- artist ---------------- */

/**
 * The credited artists, each as its own list of words — so containment is
 * checked on whole names: "Queen" is inside "Queensrÿche" as text and is not
 * one of its artists. Single letters go: "A. R. Rahman" ≡ "AR Rahman".
 */
export function artistNames(value) {
  return normalize(value)
    .split(ARTIST_SEPARATORS)
    .map((name) => wordsOf(name).filter((w) => w.length > 1))
    .filter((w) => w.length);
}

/** Whether [outer] contains [inner] as a run of whole words. */
function runOf(outer, inner) {
  if (!inner.length || inner.length > outer.length) return false;
  for (let at = 0; at + inner.length <= outer.length; at++) {
    if (inner.every((w, k) => outer[at + k] === w)) return true;
  }
  return false;
}

const sameArtist = (a, b) => runOf(a, b) || runOf(b, a);

/** Whether both credits name at least one of the same artists. */
export function sharesArtist(wanted, got) {
  const want = artistNames(wanted);
  const have = artistNames(got);
  return want.length > 0 && have.length > 0 && want.some((w) => have.some((h) => sameArtist(w, h)));
}

const nameKey = (sets) => sets.map((n) => n.join(' ')).sort().join('|');

/**
 * Points for the credit agreeing, or null when it disagrees. The disagreement
 * that matters is a cover: same title, different singer. The agreement that
 * has to survive is a *partial* credit ("Atif Aslam" vs "Atif Aslam, Tulsi
 * Kumar" are one recording with two spellings of its credit). A side with no
 * credit at all scores zero rather than failing.
 */
export function artistScore(wanted, got) {
  const want = artistNames(wanted);
  const have = artistNames(got);
  if (!want.length || !have.length) return 0;
  if (!sharesArtist(wanted, got)) return null;
  if (nameKey(want) === nameKey(have)) return ARTIST_EXACT;
  const overlapCount = want.filter((w) => have.some((h) => sameArtist(w, h))).length;
  const extraMismatch = have.filter((h) => !want.some((w) => sameArtist(w, h))).length;
  // Reward candidates that share multiple credited artists (e.g. singer + composer)
  // over rows that only share the composer with a completely different singer.
  const bonus = Math.min(10, Math.max(0, overlapCount - 1) * 6);
  const penalty = Math.min(6, extraMismatch * 3);
  return Math.max(4, Math.min(ARTIST_EXACT - 1, ARTIST_SHARED + bonus - penalty));
}

/* ---------------- duration / album / explicit ---------------- */

/** "3:45" or "1:02:03" as whole seconds; null for anything else. */
export function secondsOf(text) {
  if (text == null) return null;
  const parts = String(text).trim().split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  let total = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p.trim())) return null;
    total = total * 60 + parseInt(p.trim(), 10);
  }
  return total > 0 ? total : null;
}

/**
 * Points for the runtimes agreeing, or null when too far apart to be the same
 * recording — the strongest signal, catching what titles cannot: the
 * ten-minute loop, the album-side upload, the snippet.
 */
function durationScore(wanted, got, allowVideoDrift = false) {
  if (wanted == null || got == null) return 0;
  const drift = Math.abs(wanted - got);
  if (drift > DURATION_LIMIT_SEC && allowVideoDrift && drift <= VIDEO_DURATION_LIMIT_SEC) return 0;
  if (drift > DURATION_LIMIT_SEC) return null;
  return drift <= DURATION_TIGHT_SEC ? DURATION_TIGHT : DURATION_LOOSE;
}

/** Punctuation, spacing and a trailing edition label are formatting, not identity. */
export function albumKey(value) {
  let text = normalize(value || '').trim();
  if (!text) return null;
  for (let pass = 0; pass < BRACKET_PASSES; pass++) text = text.replace(BRACKETED, ' ');
  const words = wordsOf(text).filter((w) => !ALBUM_NOISE_WORDS.has(w));
  const key = words.join('');
  return key || null;
}

/**
 * Exact release agreement is deliberately stronger than the difference between
 * a tight and a loose runtime. A disagreement is not a veto: compilations can
 * contain the same master.
 */
function albumScore(wanted, got) {
  const want = albumKey(wanted);
  const have = albumKey(got);
  if (!want || !have) return 0;
  return want === have ? ALBUM_EXACT : 0;
}

const CLEAN_TAG_RE =
  /\((?:[^)]*\b)?(?:clean(?:\s+(?:version|edit|radio|cut))?|censored|radio\s+clean)(?:\b[^)]*)?\)|\[(?:[^\]]*\b)?(?:clean(?:\s+(?:version|edit|radio|cut))?|censored|radio\s+clean)(?:\b[^\]]*)?\]|\bclean\s+(?:version|edit)\b/i;
const EXPLICIT_TAG_RE =
  /\((?:[^)]*\b)?(?:explicit(?:\s+(?:version|edit|cut))?|uncensored)(?:\b[^)]*)?\)|\[(?:[^\]]*\b)?(?:explicit(?:\s+(?:version|edit|cut))?|uncensored)(?:\b[^\]]*)?\]|\bexplicit\s+(?:version|edit)\b/i;

/** Infer explicitness from explicit/clean edition tags when metadata omits the flag. */
export function inferExplicit(title, album = null) {
  const hay = `${title || ''} ${album || ''}`;
  if (CLEAN_TAG_RE.test(hay)) return false;
  if (EXPLICIT_TAG_RE.test(hay)) return true;
  return null;
}

/** Clean and uncensored editions can be metadata-identical: when both state the flag they must agree. */
function explicitScore(wanted, got) {
  if (wanted == null) return 0;
  if (got == null) return 0;
  return wanted !== got ? null : EXPLICIT_EXACT;
}

/** Take markers carried by the release rather than the row. */
export function albumVersionMarkers(album) {
  return album ? parseTitle(album).versions : new Set<string>();
}

/** A nudge when both listings mention the same film or album in their asides. */
function contextScore(wanted, got) {
  for (const c of wanted.context) if (got.context.has(c)) return CONTEXT_SHARED;
  return 0;
}

/* ---------------- judging ---------------- */

/** Whether two runtimes differ by more than the same-recording limit. */
export function isSevereMismatch(expectedSec, actualSec) {
  if (expectedSec == null || actualSec == null) return false;
  return Math.abs(actualSec - expectedSec) > DURATION_LIMIT_SEC;
}

const SEQUEL_RE = /\b(?:(?:part|pt|vol|volume|chapter)\s*([0-9]+|[ivx]+)|([2-9]|1[0-9]|ii|iii|iv|vi|vii|viii|ix))\b/i;
const ROMAN_NUM = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };
const extractSequelNum = (s) => {
  const m = s.match(SEQUEL_RE);
  const raw = (m?.[1] || m?.[2] || '').toLowerCase();
  return raw ? (ROMAN_NUM[raw] || raw) : null;
};

/**
 * Disambiguates franchise sequels and parts (e.g. Awarapan 2 vs Awarapan, Hate Story 4 vs Hate Story).
 * Returns true if one is explicitly a numbered sequel/part and the other is a different number or unnumbered.
 */
const FILM_TAG_RE = /[(\[【]\s*(?:from|ost|soundtrack|motion\s+picture)\s*[:\-–—]?\s*([^)\]】]+?)[)\]】]/i;
const FILM_PACKAGING_STRIP_RE = /\s*(?:[([【]\s*(?:from|ost|soundtrack|motion\s+picture)\b[^)\]】]*[)\]】]|\|\s*[^|]+$)/gi;
const ANTHOLOGY_ALBUM_RE = /\b(?:complete\s+soundtrack|all\s+songs|collection|best\s+of|greatest\s+hits|anthology|superhits|hits\s+of|jukebox|mashup)\b/i;
const ALBUM_SUFFIX_RE = /\s*(?:[-–—|]+\s*(?:single|ep|soundtrack|ost)\b|[(\[]\s*(?:original\s+motion\s+picture\s+soundtrack|motion\s+picture\s+soundtrack|soundtrack|deluxe(?:\s+edition)?|remastered)\s*[)\]])/gi;

/** Remove trailing film/soundtrack packaging (`(From "Movie 2")`, `| Movie`) so title sequel numbers stay purely song-level. */
export function stripFilmPackaging(title) {
  if (!title) return '';
  return String(title).replace(FILM_PACKAGING_STRIP_RE, ' ').replace(/\s+/g, ' ').trim();
}

/** Extract the film/release name for franchise sequel checks, ignoring multi-movie anthology titles. */
export function extractFilmContext(title, album) {
  const t = String(title || '');
  const tag = t.match(FILM_TAG_RE);
  if (tag?.[1]) {
    const cleanedTag = tag[1].replace(/["'“”‘’]/g, '').replace(ALBUM_SUFFIX_RE, '').trim();
    if (cleanedTag) return cleanedTag;
  }
  const alb = String(album || '').trim();
  if (!alb || ANTHOLOGY_ALBUM_RE.test(alb)) return '';
  return alb.replace(ALBUM_SUFFIX_RE, '').replace(/["'“”‘’]/g, '').trim();
}

export function areSequelClash(a, b) {
  if (!a || !b) return false;
  const sA = String(a).toLowerCase();
  const sB = String(b).toLowerCase();
  const numA = extractSequelNum(sA);
  const numB = extractSequelNum(sB);
  if (numA && numB && numA !== numB) return true;
  if ((numA && !numB) || (!numA && numB)) {
    const stripRe = new RegExp(SEQUEL_RE.source, 'gi');
    const baseA = sA.replace(stripRe, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const baseB = sB.replace(stripRe, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (baseA && baseB && (baseA === baseB || (baseA.length >= 4 && baseB.length >= 4 && (baseA.includes(baseB) || baseB.includes(baseA))))) {
      return true;
    }
  }
  return false;
}

/** Both sides state a runtime and agree within `seconds`. */
export function withinSeconds(candidate, target, seconds) {
  const wanted = target.durationSec;
  if (wanted == null) return false;
  const got = candidate.durationSec;
  if (got == null) return false;
  return Math.abs(wanted - got) <= seconds;
}

/**
 * How confident this candidate is the same recording, or null when it is not.
 * Null is the common answer and the safe one.
 */
export function score(candidate, target) {
  const targetFilm = extractFilmContext(target.title, target.album);
  const candFilm = extractFilmContext(candidate.title, candidate.album);
  if (targetFilm && candFilm && areSequelClash(targetFilm, candFilm)) {
    return null;
  }
  if (areSequelClash(stripFilmPackaging(target.title), stripFilmPackaging(candidate.title))) {
    return null;
  }

  const wanted = parseTitle(target.title, target.artist);
  const got = parseTitle(candidate.title, candidate.artist);
  if (!wanted.core || !got.core) return null;
  // Same word, different script: katakana コイコガレ vs romaji koikogare.
  // Past that, a guarded containment absorbs minor punctuation differences (<= 3 chars).
  const diffLen = Math.abs(wanted.core.length - got.core.length);
  const isTitleMatch =
    wanted.core === got.core ||
    romajiOf(wanted.core) === romajiOf(got.core) ||
    (wanted.core.length >= 6 && got.core.length >= 6 && diffLen <= 3 &&
      (wanted.core.includes(got.core) || got.core.includes(wanted.core))) ||
    // the same words in Devanagari and Latin (see the bridge above)
    indicBridge(wanted.core, got.core);
  // Sanitised names that are nearly the same string are the same title: a
  // stray mark or a spacing slip must not cost a perfect recording.
  const nearCore =
    !isTitleMatch &&
    wanted.core.length >= 5 &&
    got.core.length >= 5 &&
    proximity(wanted.core, got.core) >= 0.91;
  if (!isTitleMatch && !nearCore) return null;

  // Version markers must agree in both directions. Markers living on the
  // release come in two kinds: a wanted take found on the album completes the
  // row (one direction only); the no-vocal takes are bidirectional — a row
  // from an "INSTRUMENTAL EDITION" album *is* the instrumental even when its
  // title says nothing.
  const albumMarks = albumVersionMarkers(candidate.album);
  const effectiveVersions = new Set(got.versions);
  for (const m of albumMarks) if (NOVOCAL_TAKES.has(m) || wanted.versions.has(m)) effectiveVersions.add(m);
  if (wanted.versions.size !== effectiveVersions.size ||
      ![...wanted.versions].every((v) => effectiveVersions.has(v))) return null;

  const creditedArtist = artistScore(target.artist, candidate.artist);
  // A near-match is only believable when the credit agrees exactly. Two
  // nearly-alike titles by two different people are two different songs.
  if (nearCore && creditedArtist == null) return null;
  // A music video's drift is credible only when the row names the same artist.
  const duration = durationScore(target.durationSec, candidate.durationSec, !!target.isVideo && creditedArtist != null);
  if (duration == null || creditedArtist == null) return null;
  const artist = creditedArtist;
  const targetExplicit = target.isExplicit ?? inferExplicit(target.title, target.album);
  const candExplicit = candidate.isExplicit ?? inferExplicit(candidate.title, candidate.album);
  const explicit = explicitScore(targetExplicit, candExplicit);
  if (explicit == null) return null;
  // Duration is checked FIRST, and the penalty grows with the drift. A row
  // that runs minutes long is a medley or a compilation, whatever its title.
  const driftPenalty = durationPenalty(target.durationSec, candidate.durationSec, {
    isVideo: Boolean(target.isVideo || candidate.isVideo),
  });
  const isCompilationAlbumTarget = isCompilationAlbum(candidate.album) && !isCompilationAlbum(target.album);
  const compilationPenalty = isCompilationAlbumTarget ? 35 : 0;
  return (
    BASE + artist + duration + albumScore(target.album, candidate.album) + explicit +
    contextScore(wanted, got) + officialWeight(candidate) - driftPenalty - compilationPenalty
  );
}

/** Permissive retrieval ranking for metadata candidates. */
export function ranked(candidates, target) {
  const scored = [];
  for (const c of candidates) {
    // A bootleg, an AI cover, a speed-up: refused before anything else.
    if (isBlacklisted(c.title, c.channel, c.channelTitle, c.uploader)) continue;
    const s = score(c, target);
    if (s != null) scored.push([c, s]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

/** The best of the candidates that is genuinely the target, or null. */
export function best(candidates, target) {
  return ranked(candidates, target)[0] || null;
}

export type AudioIntent = 'studio' | 'selectedEdition' | 'exactVideo';
export interface RecordingEvidence {
  id?: string;
  source?: string;
  title: string;
  artist?: string;
  artists?: string[];
  artistIds?: (string | null)[];
  artistCredits?: { name: string; id?: string | null; roles?: string[] }[];
  requiredArtists?: string[];
  album?: string;
  durationSec?: number;
  duration?: number;
  isExplicit?: boolean;
  explicit?: boolean;
  isrc?: string;
  language?: string;
  subtitle?: string;
  edition?: string;
  isVideo?: boolean;
  intent?: AudioIntent;
  channel?: string;
  uploader?: string;
}

const creditKey = (name: string) => normalize(stripTags(name)).normalize('NFD')
  .replace(/(\p{Script=Latin})\p{M}+/gu, '$1').replace(NON_ALNUM, '');

function creditKeys(row: RecordingEvidence) {
  const names = row.artists?.length ? row.artists : splitArtists(row.artist);
  return new Set(names.map(creditKey).filter(Boolean));
}

export function normalizeIsrc(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code) ? code : null;
}

/** Candidate index only. Version, artist, language and release still need checking. */
export function recordingTitleKey(row: RecordingEvidence): string {
  return parseTitle(stripTags(row.title).replace(/\s*\|\s*/g, ' | '), row.artist || row.artists?.join(', ')).core;
}

// Read the raw labels before removing packaging for the title comparison.
// "Live While We're Young" is a title. "Song | Live" is a performance.
function editionMarkers(row: RecordingEvidence) {
  const markers = new Set<string>();
  for (const [index, raw] of [row.title, row.album, row.edition, row.subtitle].entries()) {
    if (!raw) continue;
    const text = normalize(stripTags(raw)).replace(/\s*\|\s*/g, ' | ').replace(/(\w)[-–—](?=\w)/g, '$1 ');
    for (const marker of parseTitle(text, row.artist).versions) markers.add(marker);
    if (index >= 2) classify(text, markers, new Set());
    if (/(?:^|[\s([])(?:live\s+(?:at|from|in concert|on tour)|concert|unplugged|eclipsa|re recorded|rehearsal|karaoke|acoustic|instrumental|radio edit|radio version|tour performance)\b/.test(text)
        || /(?:\s|^)live$/.test(text)) {
      for (const word of wordsOf(text)) if (VERSION_WORDS.has(word) || word === 'rehearsal') markers.add(word);
      if (/\bre recorded\b/.test(text)) markers.add('re-recorded');
    }
    if (/\b(?:skit|dialogue|reaction|fanmade|tribute|performance group|as made famous|in the style of)\b/.test(text)) markers.add('alternate');
  }
  return [...markers].sort().join('|');
}

export function audioIntent(row: RecordingEvidence): AudioIntent {
  return row.intent ?? (editionMarkers(row) ? 'selectedEdition' : 'studio');
}

function releaseOf(row: RecordingEvidence) {
  const title = stripTags(row.title);
  const film = title.match(/(?:^|\|)\s*(?:from|ost|soundtrack)\s+["“]?([^|"”]+)/i)?.[1];
  return film?.trim() || extractFilmContext(title, '') ||
    extractFilmContext(stripTags(row.album), row.album);
}

function runtime(row: RecordingEvidence) {
  const value = row.durationSec ?? row.duration;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function explicitness(row: RecordingEvidence) {
  return row.isExplicit ?? row.explicit ?? inferExplicit([row.title, row.edition, row.subtitle].join(' '), row.album);
}

/** Playback gate. Retrieval scores and availability never override a veto. */
export function recordingEligibility(candidate: RecordingEvidence, target: RecordingEvidence) {
  const reject = (reason: string) => ({ ok: false, score: 0, reason });
  if (target.intent === 'exactVideo') {
    return target.id && candidate.id === target.id
      ? { ok: true, score: 1000, reason: 'exact-video' } : reject('media-id');
  }
  if (!candidate.title || !target.title) return reject('missing-title');
  if (isBlacklisted(candidate.title, candidate.album, candidate.channel, candidate.uploader, candidate.edition, candidate.subtitle)) return reject('blacklist');
  const code = normalizeIsrc(target.isrc), other = normalizeIsrc(candidate.isrc);
  if (code && other && code !== other) return reject('isrc');
  if (target.language && candidate.language && normalize(target.language) !== normalize(candidate.language)) return reject('language');
  const wantEdit = explicitness(target), gotEdit = explicitness(candidate);
  if (wantEdit != null && gotEdit != null && wantEdit !== gotEdit) return reject('explicit');
  if (editionMarkers(target) !== editionMarkers(candidate)) return reject('edition');

  const wantedRelease = releaseOf(target), gotRelease = releaseOf(candidate);
  if (areSequelClash(wantedRelease, gotRelease) ||
      areSequelClash(stripFilmPackaging(target.title), stripFilmPackaging(candidate.title))) return reject('sequel');
  const release = !!albumKey(wantedRelease) && albumKey(wantedRelease) === albumKey(gotRelease);
  if (wantedRelease && gotRelease && !release &&
      [target, candidate].every(r => FILM_TAG_RE.test(r.title) || /\bsoundtrack\b/i.test(r.album))) return reject('film');

  const a = recordingTitleKey(target), b = recordingTitleKey(candidate);
  if (!a || !b || (a !== b && romajiOf(a) !== romajiOf(b) && !indicBridge(a, b))) return reject('title');
  const wanted = creditKeys(target), got = creditKeys(candidate);
  const features = new Set(extractRequiredFeatures(candidate.title).map(creditKey));
  const required = [...extractRequiredFeatures(target.title), ...(target.requiredArtists || [])].map(creditKey);
  if (required.some(key => !got.has(key) && !features.has(key))) return reject('feature');
  if (!wanted.size || !got.size || ![...wanted].every(key => got.has(key) || features.has(key))) return reject('performer');

  const start = runtime(target), end = runtime(candidate);
  const drift = start && end ? Math.abs(start - end) : null;
  const sameCode = !!code && code === other;
  const corroborated = sameCode || release;
  const videoMaster = target.isVideo && (corroborated || wanted.size >= 3);
  if (drift == null && !corroborated) return reject('missing-runtime');
  if (drift != null && drift > (corroborated ? 6 : 3) && !videoMaster) return reject('duration');
  const reason = sameCode ? 'isrc' : videoMaster && drift > 6 ? 'video-master' : release ? 'release' : 'credits-runtime';
  const score = (sameCode ? 500 : 0) + (release ? 100 : 0) + (wantEdit != null && gotEdit === wantEdit ? 20 : 0)
    + (got.size === wanted.size ? 10 : 0) + (drift == null ? 0 : Math.max(0, 8 - drift));
  return { ok: true, reason, score };
}

// A composer or writer can be common to multiple performances. An unspecified
// role remains a performer, so an unlabelled second singer cannot disappear.
const NON_PERFORMING_ROLE = /^(?:composer|music director|lyricist|songwriter|writer|producer|arranger|author|publisher)$/i;

function recordingPerformers(row: RecordingEvidence) {
  const credits = row.artistCredits?.length
    ? row.artistCredits.filter(c => !c.roles?.length || c.roles.some(role => !NON_PERFORMING_ROLE.test(role.trim())))
    : (row.artists?.length ? row.artists : splitArtists(row.artist)).map((name, i) => ({ name, id: row.artistIds?.[i] }));
  const identifiers = new Map<string, string>();
  for (const { name, id } of credits) {
    if (!id) continue;
    // A raw number only has meaning within its provider and entity type.
    const match = /^(dz|deezer|apple|itunes|yt|saavn):(.+)$/.exec(String(id));
    const provider = match?.[1] || row.source;
    if (!provider) continue;
    const namespace = provider === 'dz' ? 'deezer' : provider === 'apple' ? 'itunes' : provider;
    const key = namespace + ':' + creditKey(name);
    const value = match?.[2] || String(id);
    if (identifiers.has(key) && identifiers.get(key) !== value) return null;
    identifiers.set(key, value);
  }
  const album = typeof row.album === 'object' ? (row.album as {title?: string})?.title : row.album;
  return { evidence: { ...row, album, artists: credits.map(c => c.name), artist: '' }, identifiers };
}

// "Remix" is a class of takes. Keep named remixers, languages, venues and
// part numbers attached to their labels when comparing durable aliases.
const LANGUAGE_LABEL = /^(?:hindi|punjabi|bhojpuri|haryanvi|marathi|tamil|telugu|kannada|malayalam|bengali|gujarati|urdu|english|spanish|french|german|portuguese|japanese|korean|mandarin|cantonese)$/;

function takeNames(row: RecordingEvidence) {
  const names = new Set<string>();
  const segments = [row.edition, row.subtitle];
  for (const raw of [row.title, row.album]) {
    const text = normalize(stripTags(raw));
    for (const m of text.matchAll(BRACKETED)) segments.push(m[1]);
    segments.push(...text.replace(BRACKETED, ' ').split(/\s+[-–—]+\s+|\|/).slice(1));
    if (/^live\s+(?:at|from|in)\b/.test(text)) segments.push(text);
  }
  for (const segment of segments) {
    const words = wordsOf(normalize(stripTags(segment)).replace(/[-–—]/g, ' '));
    if (LANGUAGE_LABEL.test(words.join(' ')) ||
        (!NEUTRAL_SEGMENTS.has(words.join('')) && words.some(word => VERSION_WORDS.has(word)))) {
      names.add(words.join(' '));
    }
  }
  return [...names].sort().join('|');
}

/** A durable alias must work in both directions. Playback's one-way recovery
 * from a film cut to the studio master is never evidence for joining the two. */
export function recordingCompatibility(a: RecordingEvidence, b: RecordingEvidence): { ok: boolean; reason: string } {
  const reject = (reason: string) => ({ ok: false, reason });
  if (a.isVideo || b.isVideo || a.intent === 'exactVideo' || b.intent === 'exactVideo') return reject('video');
  const left = recordingPerformers(a), right = recordingPerformers(b);
  if (!left || !right) return reject('artist-id');
  for (const [key, id] of left.identifiers) {
    if (right.identifiers.has(key) && right.identifiers.get(key) !== id) return reject('artist-id');
  }
  const first = left.evidence, second = right.evidence;
  const forward = recordingEligibility(first, second);
  if (!forward.ok) return reject(forward.reason);
  const reverse = recordingEligibility(second, first);
  if (!reverse.ok) return reject(reverse.reason);
  if (takeNames(first) !== takeNames(second)) return reject('edition');
  const tail = (row: RecordingEvidence) => stripTags(row.title).split('|')[1]?.trim();
  if (areSequelClash(tail(first), tail(second))) return reject('sequel');
  if ([first, second].every(row => FILM_TAG_RE.test(row.title) || /^(?:from|soundtrack|ost)\s/i.test(tail(row))) &&
      albumKey(releaseOf(first)) !== albumKey(releaseOf(second))) return reject('film');
  if (forward.reason !== 'isrc') {
    // An unmarked listing can be clean. Do not infer the explicit cut.
    if ((explicitness(first) === true) !== (explicitness(second) === true)) return reject('uncertain-edit');
    // Transliteration is useful for retrieval but an ambiguous consonant
    // match and similar length alone cannot establish an alias.
    if (forward.reason !== 'release' && recordingTitleKey(first) !== recordingTitleKey(second)) return reject('title');
  }
  return { ok: true, reason: forward.reason };
}

export function rankEligibleRecordings<T extends RecordingEvidence>(rows: T[], target: RecordingEvidence): T[] {
  const ranked = rows.map(row => ({ row, decision: recordingEligibility(row, target) }))
    .filter(hit => hit.decision.ok)
    .sort((a, b) => b.decision.score - a.decision.score || (a.row.id || '').localeCompare(b.row.id || ''));
  const accepted: T[] = [];
  for (const { row, decision } of ranked) {
    const compatible = accepted.every(other =>
      recordingEligibility(row, other).ok && recordingEligibility(other, row).ok);
    if (compatible) accepted.push(row);
    else if (decision.score === ranked[0].decision.score) return [];
  }
  return accepted;
}

/** A video runtime is supporting evidence only after a recording match. */
export function bestOfficialAudioForVideo(candidates, target) {
  return rankEligibleRecordings(candidates, { ...target, isVideo: true })[0] ?? null;
}

/**
 * Whether otherwise-valid rows describe more than one release while the
 * requested track gives us no release to choose with. JioSaavn has catalogue
 * collisions where title and artist are identical but the audio is not;
 * picking the runtime-nearest row is unsafe when a different recording can be
 * only a second nearer. Callers treat this as a conservative miss.
 */
export function hasConflictingAlbums(candidates, target) {
  if (target.album) return false;
  const comparable = target.durationSec != null
    ? candidates.filter((c) => withinSeconds(c, target, DURATION_LIMIT_SEC))
    : candidates;
  // No catalogue audio is within the normal window: the shape of an unlabelled
  // music video — release disagreement cannot be resolved from that runtime.
  if (target.durationSec != null && !comparable.length) return false;
  const keys = new Set();
  for (const c of comparable) {
    const k = albumKey(c.album);
    if (k) keys.add(k);
  }
  return keys.size > 1;
}

/**
 * Resolves a release collision only when one candidate is plainly more
 * specifically credited than every other close-duration candidate: a film's
 * original release names the whole vocal ensemble while compilation rows
 * reduce it. A single name cannot establish that; otherwise keep the fallback.
 */
export function uniquelyMostCreditedCloseMatch(candidates, target) {
  const close = candidates.filter((c) => withinSeconds(c, target, DURATION_LIMIT_SEC));
  if (close.length < 2) return null;
  const rank = close.map((c) => [c, artistNames(c.artist).length]);
  const topCredits = Math.max(...rank.map(([, n]) => n));
  if (topCredits < 2) return null;
  const winners = rank.filter(([, n]) => n === topCredits).map(([c]) => c);
  return winners.length === 1 ? winners[0] : null;
}

/** Normalize any track/row object into the shape expected by `score()` and `ranked()`. */
export function toMatchCandidate(track) {
  if (!track) return null;
  const artist =
    track.artist != null
      ? String(track.artist)
      : Array.isArray(track.artists)
        ? track.artists.join(', ')
        : '';
  const rawDur = track.durationSec ?? track.duration;
  const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : null;
  return {
    ...track,
    title: track.title || '',
    artist,
    durationSec,
    album: track.album || null,
    isExplicit: track.isExplicit ?? track.explicit ?? null,
  };
}

/** Yes-or-no convenience for callers that don't need the confidence. */
export function matches(candidate, title, artist, durationSec = null) {
  return score(candidate, { title, artist, durationSec }) != null;
}

/**
 * Extract featured artists named in a title (e.g. "(feat. JENNIE)", "ft. A & B - Remix")
 * without bleeding into trailing dash/pipe packaging or version markers.
 */
export function extractRequiredFeatures(rawTitle = '') {
  const s = String(rawTitle || '').trim();
  if (!s) return [];
  const bracket = s.match(/[(\[]\s*(?:feat|ft|featuring)\.?\s+([^)\]]+)[)\]]/i);
  const unbracketed = !bracket
    ? s.match(/(?:^|\s)(?:feat|ft|featuring)\.?\s+([^\n\r)\]|]+?)(?=\s+[-–—|]+\s+|\s*$)/i)
    : null;
  const rawFeat = (bracket?.[1] || unbracketed?.[1] || '').trim();
  if (!rawFeat) return [];
  return splitArtists(rawFeat).filter((name) => !VERSION_WORDS.has(name.toLowerCase()));
}

/**
 * Clean a user search query or noisy track label for catalog search APIs (Deezer / Apple / Saavn):
 * drops platform packaging ("Official Video", "4K", "Full Song", "(From ...)") while preserving
 * version markers (Remix, Live, Slowed, Acoustic) and featured artists.
 */
export function cleanSearchQuery(raw = '') {
  const original = String(raw ?? '').trim();
  if (!original) return '';
  let text = original
    .normalize('NFKC')
    .replace(CJK_OPEN, '(')
    .replace(CJK_CLOSE, ')');

  // Drop bracketed asides that contain only packaging / noise / "From <Movie>"
  text = text.replace(/[(\[]([^()[\]]*)[)\]]/g, (whole, inner) => {
    const words = wordsOf(inner.toLowerCase());
    if (!words.length) return ' ';
    if (/^\s*from\b/i.test(inner)) return ' ';
    if (words.some((w) => VERSION_WORDS.has(w))) return whole;
    if (words.every((w) => NOISE_WORDS.has(w) || /^\d{3,4}p?$/i.test(w))) return ' ';
    return whole;
  });

  // Convert "Artist - Title" / "Title | Movie" separators into spaces while dropping pure noise tails
  const segments = text.split(/\s*(?:\||[-–—]{1,2})\s+/).map((p) => p.trim()).filter(Boolean);
  const kept = segments.filter((seg, idx) => {
    if (idx === 0) return true;
    const words = wordsOf(seg.toLowerCase());
    if (!words.length) return false;
    if (/^from\b/i.test(seg)) return false;
    if (words.some((w) => VERSION_WORDS.has(w))) return true;
    return !words.every((w) => NOISE_WORDS.has(w) || TRAILING_NOISE.has(w) || /^\d{3,4}p?$/i.test(w));
  });

  const joined = (kept.length ? kept.join(' ') : text)
    .replace(/\b(?:official\s+(?:music\s+)?(?:video|audio)|lyric\s+video|full\s+(?:song|video|audio)|hd|hq|4k)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return joined || original;
}

/* ---------------- string proximity (Levenshtein) ---------------- */

/** The edit distance between two strings. */
export function levenshtein(a, b) {
  const s = String(a ?? '');
  const t = String(b ?? '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  let cur = new Array(t.length + 1);
  for (let i = 1; i <= s.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = cur.slice();
  }
  return prev[t.length];
}

/** How alike two strings are, from 0 (nothing in common) to 1 (identical). */
export function proximity(a, b) {
  const s = String(a ?? '');
  const t = String(b ?? '');
  const longest = Math.max(s.length, t.length);
  if (!longest) return 1;
  return 1 - levenshtein(s, t) / longest;
}

/* ---------------- duration-first validation ---------------- */

/** Past this, an audio candidate is a different recording, not the same one. */
export const AUDIO_DURATION_TOLERANCE_SEC = 5;
/** A music video runs long: a visual intro is not a different recording. */
export const VIDEO_DURATION_TOLERANCE_SEC = 35;

/**
 * The penalty for a candidate whose runtime disagrees with the source.
 *
 * Duration is checked FIRST, before any name comparison: a row that runs
 * 4 minutes longer than the track asked for is a medley, an extended mix
 * or a compilation, whatever its title says. The penalty grows with the
 * drift and is capped, so a wild candidate can never out-score a close one.
 */
export function durationPenalty(sourceSec, candidateSec, { isVideo = false } = {}) {
  if (sourceSec == null || candidateSec == null) return 0;
  const tolerance = isVideo ? VIDEO_DURATION_TOLERANCE_SEC : AUDIO_DURATION_TOLERANCE_SEC;
  const drift = Math.abs(sourceSec - candidateSec);
  if (drift <= tolerance) return 0;
  return Math.min(60, Math.round((drift - tolerance) / 2));
}

/* ---------------- rejection blacklist ---------------- */

/**
 * Low-effort content, refused outright. A bootleg remix, an AI cover, a
 * lo-fi edit, a speed-up, a fan compilation — none of these is the
 * recording the listener asked for, however exactly the title matches.
 */
export const REJECT_BLACKLIST = [
  /boot\s?leg/i,
  /\bai[\s._-]?(?:cover|version|song|generated|remix|made)/i,
  /\ba\.?i\.?\s+(?:cover|generated|version|song)/i,
  /\bgenerated\s+by\s+(?:ai|suno|udio)\b/i,
  /\b(?:suno|udio)\b/i,
  /\blo-?fi\s+(?:edit|remix|mix|version|cover)/i,
  /\bsped\s?up\b/i,
  /\bspeed\s?up\b/i,
  /\bslowed\s+and\s+reverb\b/i,
  /\bnightcore\b/i,
  /\b\d+d\s+audio\b/i,
  /\bfan\s+(?:compilation|made|made\s+compilation|mix)\b/i,
  /\bmegamix\b/i,
  /\bbutterfly\s+effect\b/i,
  /\bcover\s+band\b/i,
  /\btribute\s+(?:band|cover)\b/i,
  /\breverb\s+version\b/i,
  /\bvinyl\s+noise\s+version\b/i,
];

/** Whether a title or channel names content this build refuses to play. */
export function isBlacklisted(...texts) {
  for (const text of texts) {
    if (!text) continue;
    const value = String(text);
    if (REJECT_BLACKLIST.some((pattern) => pattern.test(value))) return true;
  }
  return false;
}

/* ---------------- official-source weighting ---------------- */

/** A VEVO channel: the label's own channel, the strongest signal there is. */
export const OFFICIAL_VEVO_WEIGHT = 45;
/** A verified artist channel or a badge the platform awarded. */
export const OFFICIAL_BADGE_WEIGHT = 30;
/** An "Official …" channel, or the auto-generated artist "Topic" channel. */
export const OFFICIAL_CHANNEL_WEIGHT = 18;

/**
 * How much a candidate's provenance is worth. Official sources are
 * preferred over an unknown upload carrying the same title — the platform's
 * own channels are the ones that hold the real recording.
 */
export function officialWeight(candidate) {
  if (!candidate) return 0;
  if (candidate.verified === true) return OFFICIAL_BADGE_WEIGHT;
  const channel = normalize(candidate.channel || candidate.channelTitle || candidate.uploader || '');
  if (!channel) return 0;
  if (channel.includes('vevo')) return OFFICIAL_VEVO_WEIGHT;
  if (/\bofficial\b/.test(channel)) return OFFICIAL_CHANNEL_WEIGHT;
  // YouTube Music's auto-generated artist channel: the catalogue's own audio.
  if (/\btopic\b/.test(channel)) return OFFICIAL_CHANNEL_WEIGHT;
  return 0;
}

