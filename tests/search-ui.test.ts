import { expect, test } from "bun:test";
import { choiceKey, searchChoices, searchRows } from "../web/src/lib/searchRows.ts";
import type { SearchRow } from "../web/src/lib/types.ts";

const song = (id: string, recordingId: string, isVideo = false): SearchRow => ({
  kind: "track",
  track: { source: isVideo ? "yt" : "apple", id, recordingId, title: "Gehra Hua", artists: ["Arijit Singh"], duration: 362, isVideo },
});

test("flattened search pages share one queue across top, preview and later tracks", () => {
  const top = { ...song("a", "one"), kind: "top" } as SearchRow;
  const later = ["2", "3", "4", "5", "6"].map(id => song(id, id));
  const artist = { kind: "browse", item: { kind: "artist", id: "a", title: "Arijit Singh" } } as const;
  const rows = searchRows([top, artist, ...later, song("b", "one"), artist]);
  expect(rows).toEqual([top, artist, ...later]);
  const queue = rows.flatMap(row => row.kind === "browse" ? [] : [row.track]);
  expect(queue.map(t => t.id)).toEqual(["a", "2", "3", "4", "5", "6"]);
  expect(searchRows([song("v", "one", true), song("w", "one", true)])).toHaveLength(2);
});

test("keyboard target survives a reorder and disappears for obsolete drafts", () => {
  const first = song("a", "one"), second = song("b", "two");
  const choices = searchChoices("geh", "geh", { rows: [first, second, first], items: ["GEHRA HUA!", "Gehra Hua remix", "gehra hua remix"] });
  expect(choices).toEqual([first, second, "Gehra Hua remix"]);
  const active = choiceKey(choices[1]);
  expect([second, first].find(r => choiceKey(r) === active)).toBe(second);
  expect(searchChoices("new", "geh", { rows: [first], items: [] })).toEqual([]);
});
