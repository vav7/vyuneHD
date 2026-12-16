import type { SearchRow } from "../web/src/lib/types";
export function mergeSearchPages(
  pages: SearchRow[][],
  query?: string,
): SearchRow[];
export function topMatches(rows: SearchRow[]): SearchRow[];
