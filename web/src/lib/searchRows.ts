import type { SearchRow } from "./types";

const normalized = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

export function choiceKey(row: SearchRow | string) {
  if (typeof row === "string") return "text:" + normalized(row);
  if (row.kind === "browse") return row.item.kind + ":" + row.item.id;
  const t = row.track;
  if (t.isVideo || t.mvVideoId === t.id) return "video:" + t.source + ":" + t.id;
  return t.recordingId ? "recording:" + t.recordingId : t.source + ":" + t.id;
}

export function searchRows(rows: SearchRow[]) {
  const seen = new Set<string>();
  return rows.filter(row => {
    const key = choiceKey(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function searchChoices(value: string, draft: string, data?: { rows?: SearchRow[]; items: string[] }) {
  if (!data || !draft || value.trim() !== draft) return [];
  const rows = searchRows(data.rows || []);
  const titles = new Set(rows.map(row => normalized(row.kind === "browse" ? row.item.title : row.track.title)));
  const items = data.items.filter(item => {
    const title = normalized(item);
    if (!title || titles.has(title)) return false;
    titles.add(title);
    return true;
  });
  return [...rows, ...items.slice(0, 5)];
}
