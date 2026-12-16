import { queryClient } from "@/lib/queryClient";
import {
  mergeSearchPages,
  topMatches,
} from "../../../server/search-quality.js";
import { useMemo, useState, useEffect } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Search as Lens, X } from "lucide-react";
import type { SearchFilter, SearchRow } from "@/lib/types";
import { api } from "@/lib/api";
import { playerStore as p } from "@/store/player";
import { Art, ArtistLinks, go, Shelf, Tracks } from "./Music";
import { hrefFor } from "@/components/music/links";

const filters: SearchFilter[] = [
  "all",
  "songs",
  "artists",
  "albums",
  "playlists",
  "videos",
  "saavn",
];
export function Search({ children }: { children: React.ReactNode }) {
  const params = new URLSearchParams(location.search);
  const query = params.get("q")?.trim() || "";
  const filter = filters.find((f) => f === params.get("filter")) || "all";
  const [value, setValue] = useState(query);
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    setValue(query);
    setDraft("");
  }, [query]);
  useEffect(() => {
    const timer = setTimeout(() => setDraft(value.trim()), 220);
    return () => clearTimeout(timer);
  }, [value]);
  const suggestions = useQuery({
    queryKey: ["suggest", draft],
    enabled: focused && draft.length > 1 && draft !== query,
    queryFn: ({ signal }) => api.suggest(draft, signal),
    retry: false,
  });
  useEffect(() => {
    if (!focused || draft === query || draft.length < 3) return;
    const timer = window.setTimeout(() => {
      void queryClient.prefetchInfiniteQuery({
        queryKey: ["results", draft, "all"],
        initialPageParam: "",
        getNextPageParam: () => undefined,
        queryFn: ({ signal }) => api.searchPage(draft, "all", signal),
        retry: false,
      });
    }, 320);
    return () => clearTimeout(timer);
  }, [focused, draft, query]);
  function submit(text: string, f: SearchFilter = "all") {
    setFocused(false);
    go(
      text.trim()
        ? "/search?q=" + encodeURIComponent(text.trim()) + "&filter=" + f
        : "/search",
    );
  }
  const results = useInfiniteQuery({
    queryKey: ["results", query, filter],
    enabled: !!query,
    retry: false,
    staleTime: 300000,
    initialPageParam: "",
    queryFn: ({ signal, pageParam }) =>
      pageParam
        ? api.searchMore(pageParam, filter, signal)
        : api.searchPage(query, filter, signal),
    getNextPageParam: (last, _pages, _current, loaded) =>
      last.continuation && !loaded.includes(last.continuation)
        ? last.continuation
        : undefined,
  });
  const rows = useMemo(
    () =>
      mergeSearchPages(
        results.data?.pages.map((page) => page.rows) || [],
        query,
      ),
    [results.data, query],
  );
  const tracks = rows.flatMap((r) => (r.kind === "browse" ? [] : [r.track]));
  const top = filter === "all" ? topMatches(rows) : [];
  const remaining = rows.filter((row) => !top.includes(row));
  const otherSongs = remaining.flatMap((row) =>
    row.kind === "browse" ? [] : [row.track],
  );
  const cards = remaining.flatMap((r) => (r.kind === "browse" ? [r.item] : []));

  function open(r: SearchRow) {
    if (r.kind === "browse") go(hrefFor(r.item.kind, r.item.id) || "/browse");
    else p.playQueue(tracks, tracks.indexOf(r.track));
  }
  return (
    <div data-search-scroll>
      <form
        className="vy-query"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          submit(value);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
        }}
      >
        <Lens size={17} />
        <input
          autoFocus={!query}
          type="search"
          aria-label="Search catalog"
          placeholder="Songs, artists, albums and more"
          value={value}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            setValue(e.target.value);
            setFocused(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setFocused(false);
          }}
        />
        {value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setValue("");
              submit("");
            }}
          >
            <X size={16} />
          </button>
        )}
        {focused &&
          draft === value.trim() &&
          draft !== query &&
          !!suggestions.data?.items?.length && (
            <div className="suggestions">
              {suggestions.data.items.slice(0, 6).map((s) => (
                <button type="button" key={s} onClick={() => submit(s)}>
                  <Lens size={14} />
                  {s}
                </button>
              ))}
            </div>
          )}
      </form>
      {!query ? (
        children
      ) : (
        <>
          <div className="choices" role="group" aria-label="Search filters">
            {filters.map((f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => submit(query, f)}
              >
                {f === "saavn" ? "JioSaavn" : f}
              </button>
            ))}
          </div>
          {results.isPending ? (
            <p role="status">Searching…</p>
          ) : results.isError && !results.data ? (
            <button onClick={() => results.refetch()}>
              Search failed. Try again
            </button>
          ) : !rows.length && !results.hasNextPage ? (
            <p>No results for “{query}”</p>
          ) : (
            <>
              {filter === "all" && !!top.length && (
                <>
                  <h2>Top Results</h2>
                  <div className="top-results">
                    {top.map((r, i) => {
                      const item = r.kind === "browse" ? r.item : r.track;
                      return (
                        <div className="result-cell" key={item.id + i}>
                          <button
                            className="open-result"
                            aria-label={
                              r.kind === "browse"
                                ? item.title
                                : "Play " + item.title
                            }
                            onPointerDown={() => {
                              if (r.kind !== "browse") p.prefetch(r.track);
                            }}
                            onClick={() => open(r)}
                          />
                          <span
                            className="result-art"
                            data-round={
                              r.kind === "browse" && r.item.kind === "artist"
                            }
                          >
                            <Art item={item} size={140} />
                          </span>
                          <span>
                            <strong>{item.title}</strong>
                            <small>
                              {r.kind === "browse" ? (
                                r.item.kind
                              ) : (
                                <>
                                  Song ·{" "}
                                  <ArtistLinks
                                    names={r.track.artists}
                                    ids={r.track.artistIds}
                                  />
                                </>
                              )}
                            </small>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              {(["artist", "album", "playlist"] as const).map((kind) => (
                <Shelf
                  key={kind}
                  title={kind[0].toUpperCase() + kind.slice(1) + "s"}
                  items={cards.filter((c) => c.kind === kind)}
                />
              ))}
              {!!otherSongs.length && (
                <>
                  <h2>{filter === "videos" ? "Videos" : "Songs"}</h2>
                  <Tracks tracks={otherSongs} />
                </>
              )}
              {results.hasNextPage && (
                <button
                  className="load-more"
                  disabled={results.isFetchingNextPage}
                  onClick={() => results.fetchNextPage()}
                >
                  {results.isFetchingNextPage
                    ? "Loading…"
                    : results.isFetchNextPageError
                      ? "Retry loading more"
                      : "Show More"}
                </button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
