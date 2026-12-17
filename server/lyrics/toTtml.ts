const escape = (text) =>
  String(text ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
function clock(n) {
  const ms = Math.max(0, Math.round(Number(n) || 0));
  return (
    [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
      .map((x) => String(x).padStart(2, '0'))
      .join(':') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  );
}
const timing = (t) =>
  'begin="' + clock(t.timestamp) + '" end="' + clock(Math.max((Number(t.timestamp) || 0) + 1, Number.isFinite(t.endtime) ? t.endtime : 0)) + '"';
function spans(parts, timed = true, roman = false) {
  return parts
    .map((p, i) => {
      const text = escape(roman ? p.romanizedText : p.text);
      const gap =
        !p.part && i + 1 < parts.length && !/\s$/.test(text) && !/^\s/.test(parts[i + 1].text) ? ' ' : '';
      return (timed ? '<span ' + timing(p) + '>' + text + '</span>' : text) + gap;
    })
    .join('');
}
export function clampLines(lines, youtube = false) {
  return lines.map((line, i) => {
    const next = lines[i + 1]?.timestamp;
    const limit = next > line.timestamp ? next : Infinity;
    const endtime = Math.min(line.endtime ?? limit, limit);
    const clamp = parts => parts?.map((word, j) => {
      const start = word.timestamp;
      const following = parts[j + 1]?.timestamp;
      const boundary = limit > start + 60 ? limit - 20 : limit;
      const end = Math.min(word.endtime ?? endtime, endtime, boundary,
        following > start ? following : Infinity,
        youtube && j === parts.length - 1 ? start + 1400 : Infinity);
      return {...word, endtime: Math.max(start + 1, end)};
    });
    return {...line, endtime, text: clamp(line.text), backgroundText: clamp(line.backgroundText)};
  });
}

export function toTtml(sheet) {
  const translations = [],
    roman = [],
    agents = new Map();
  const body = clampLines(sheet.lines, sheet.source === "yt")
    .map((line, i) => {
      const key = 'L' + i;
      const agent = line.agentId || (line.oppositeTurn || line.alignment === 'end' ? 'right' : 'left');
      if (!agents.has(agent)) agents.set(agent, 'v' + (agents.size + 1));
      const note = (text) => '<text for="' + key + '">' + text + '</text>';
      if (line.translation) translations.push(note(escape(line.translation)));
      if (line.text.some((p) => p.romanizedText)) roman.push(note(spans(line.text, true, true)));
      else if (line.romanizedText) roman.push(note(escape(line.romanizedText)));
      const bg = (parts) => '<span ttm:role="x-bg">' + spans(parts) + '</span>';
      const lead = line.background ? bg(line.text) : spans(line.text, line.isWordSynced);
      return (
        '<p itunes:key="' +
        key +
        '" ttm:agent="' +
        agents.get(agent) +
        '" ' +
        timing(line) +
        '>' +
        lead +
        (line.backgroundText?.length ? bg(line.backgroundText) : '') +
        '</p>'
      );
    })
    .join('\n');
  return (
    '<?xml version="1.0" encoding="UTF-8"?><tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xml:lang="und"><head><metadata>' +
    [...agents.values()].map((id) => '<ttm:agent type="person" xml:id="' + id + '"/>').join('') +
    '<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal"><translations><translation xml:lang="en">' +
    translations.join('') +
    '</translation></translations><transliterations><transliteration xml:lang="und-Latn">' +
    roman.join('') +
    '</transliteration></transliterations></iTunesMetadata></metadata></head><body><div>' +
    body +
    '</div></body></tt>'
  );
}
