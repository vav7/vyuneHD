import { Skeleton } from "./Skeleton";
import { queryClient } from "@/lib/queryClient";
import { useState, useEffect } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Search as Lens, X } from "@/components/icons/SfIcons";
import type { SearchFilter, SearchRow } from "@/lib/types";
import { api } from "@/lib/api";
import { playerStore as p } from "@/store/player";
import { artistHover, Art, Credits, hoverWarm, go, Shelf, Tracks } from "./Music";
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
function useResults(query: string, filter: SearchFilter, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["results", query, filter],
    enabled: enabled && !!query,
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
}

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
    refetchInterval:q=>focused && !q.state.data?.rows?.length && q.state.dataUpdateCount<3?900:false,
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
  const results = useResults(query, filter);
  const pages = results.data?.pages.flatMap((page) => page.rows) || [];
  // Some mixed responses contain only artist cards. Reuse the Songs
  // filter cache so the right column still offers playable recordings.
  const missingSongs = filter === "all" && pages.length > 0 && pages.every(row => row.kind === "browse");
  const songs = useResults(query, "songs", missingSongs);
  const rows = missingSongs
    ? [...pages, ...(songs.data?.pages[0]?.rows.filter(row => row.kind !== "browse").slice(0, 4) || [])]
    : pages;
  const [active, setActive] = useState(-1);
  const choices: (SearchRow | string)[] =
    focused && draft === value.trim() && draft !== query
      ? [
          ...(suggestions.data?.rows || []),
          ...(suggestions.data?.items || []).slice(0, 5),
        ]
      : [];
  function choose(r: SearchRow | string) {
    setFocused(false);
    if (typeof r === "string") submit(r);
    else if (r.kind === "browse") open(r);
    else p.playQueue([r.track]);
  }
  const tracks = rows.flatMap((r) => (r.kind === "browse" ? [] : [r.track]));
  const top = filter === "all" ? rows.slice(0, 1) : [];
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
            setActive(-1);
            setValue(e.target.value);
            setFocused(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setFocused(false);
              setActive(-1);
            }
            if (!choices.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) =>
                i < 0
                  ? e.key === "ArrowUp"
                    ? choices.length - 1
                    : 0
                  : (i + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
                    choices.length,
              );
            }
            if (e.key === "Enter" && choices[active]) {
              e.preventDefault();
              choose(choices[active]);
            }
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
        {!!choices.length && (
          <div className="suggestions vy-pane" role="listbox">
            {choices.map((r, i) => {
              const item =
                typeof r === "string"
                  ? null
                  : r.kind === "browse"
                    ? r.item
                    : r.track;
              return (
                <button
                  {...(item && "kind" in item && item.kind === "artist" ? artistHover(item.id) : {})}
                  role="option"
                  aria-selected={active === i}
                  type="button"
                  key={i}
                  onClick={() => choose(r)}
                >
                  {item ? (
                    <>
                      <Art item={item} size={42} />
                      {item.title}
                      <small>
                        {"artists" in item ? item.artists[0] : item.kind}
                      </small>
                    </>
                  ) : (
                    <>
                      <Lens size={14} />
                      {String(r)}
                    </>
                  )}
                </button>
              );
            })}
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
            <Skeleton />
          ) : results.isError && !results.data ? (
            <button onClick={() => results.refetch()}>
              Search failed. Try again
            </button>
          ) : !rows.length && !results.hasNextPage ? (
            <p>No results for “{query}”</p>
          ) : (
            <div className="search-results" key={query + filter}>
              {filter === "all" && !!top.length && (
                <>
                  <div className="search-lead">
                    <section>
                      <h2>Top Result</h2>
                      <div className="top-results">
                        {top.map((r, i) => {
                          const item = r.kind === "browse" ? r.item : r.track;
                          return (
                            <div
                              className="result-cell"
                              {...(r.kind === "browse"
                                ? (r.item.kind === "artist" ? artistHover(r.item.id) : {})
                                : hoverWarm(r.track))}
                              key={item.id + i}
                            >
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
                                  r.kind === "browse" &&
                                  r.item.kind === "artist"
                                }
                              >
                                <Art item={item} size={140} />
                              </span>
                              <span>
                                <strong>{item.title}</strong>
                                {r.kind !== "browse" && r.track.lyricMatch && (
                                  <small><b className="lyrics-match">Lyrics Match</b> {r.track.lyricMatch}</small>
                                )}
                                <small>
                                  {r.kind === "browse" ? (
                                    r.item.kind
                                  ) : (
                                    <>
                                      Song · <Credits track={r.track} />
                                    </>
                                  )}
                                </small>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                    <section>
                      {!!otherSongs.length && (
                        <>
                          <h2>Songs</h2>
                          <Tracks tracks={otherSongs.slice(0, 4)} />
                        </>
                      )}
                    </section>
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
              {otherSongs.length > (top.length ? 4 : 0) && (
                <>
                  <h2>{filter === "videos" ? "Videos" : "Songs"}</h2>
                  <Tracks tracks={otherSongs.slice(top.length ? 4 : 0)} />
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
            </div>
          )}
        </>
      )}
    </div>
  );
}
