import { motion } from "motion/react";
import { selectionSpring } from "./motion";
import { LoadingMusic } from "./LoadingMusic";
import { choiceKey, searchChoices, searchRows } from "@/lib/searchRows";
import { useState, useEffect } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Search as Lens, X } from "@/components/icons/SfIcons";
import type { SearchFilter, SearchRow } from "@/lib/types";
import { api } from "@/lib/api";
import { playerStore as p } from "@/store/player";
import { artistHover, SuggestionPortrait, Art, Credits, hoverWarm, go, Shelf, Tracks } from "./Music";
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
function useResults(query: string, filter: SearchFilter) {
  return useInfiniteQuery({
    queryKey: ["results", query, filter],
    enabled: !!query,
    retry: false,
    initialPageParam: "",
    queryFn: ({ signal, pageParam }) =>
      pageParam
        ? api.searchMore(query, pageParam, filter, signal)
        : api.searchPage(query, filter, signal),
    staleTime: ({ state }) => state.data?.pages.some(page => page.partial || page.stale || !page.rows.length)
      ? 5000 : 300000,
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
  const [activeKey, setActiveKey] = useState("");
  useEffect(() => {
    setValue(query);
    setDraft("");
    setActiveKey("");
  }, [query]);
  const term = value.trim();
  useEffect(() => {
    if (!focused || term === query || term.length < 2) return;
    const timer = setTimeout(() => setDraft(term), 220);
    return () => clearTimeout(timer);
  }, [focused, term, query]);
  // Detach immediately so React Query aborts during the next debounce.
  const currentDraft = focused && draft === term && draft !== query ? draft : "";
  const suggestions = useQuery({
    queryKey: ["suggest", currentDraft],
    enabled: !!currentDraft,
    queryFn: ({ signal }) => api.suggest(currentDraft, signal),
    staleTime: ({ state }) => state.data?.partial || state.data?.stale || !state.data?.rows?.length ? 5000 : 60000,
    retry: false,
  });
  function dismiss() {
    setFocused(false);
    setActiveKey("");
    setDraft("");
  }
  function submit(text: string, f: SearchFilter = "all") {
    dismiss();
    go(
      text.trim()
        ? "/search?q=" + encodeURIComponent(text.trim()) + "&filter=" + f
        : "/search",
    );
  }
  const results = useResults(query, filter);
  const pages = results.data?.pages || [];
  const rows = searchRows(pages.flatMap(page => page.rows));
  const choices = searchChoices(term, currentDraft, suggestions.data);
  const active = choices.findIndex(choice => choiceKey(choice) === activeKey);
  function choose(r: SearchRow | string) {
    dismiss();
    if (typeof r === "string") submit(r);
    else if (r.kind === "browse") open(r);
    else p.playQueue([r.track]);
  }
  const tracks = rows.flatMap((r) => (r.kind === "browse" ? [] : [r.track]));
  const correction = rows.flatMap(row =>
    row.kind === "track" && row.correction ? [row.correction] : [],
  )[0];
  const primary = rows.filter(row => row.kind !== "track" || !row.section);
  const top = filter === "all" ? primary.slice(0, 1) : [];
  const remaining = primary.filter((row) => !top.includes(row));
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
          if (!e.currentTarget.contains(e.relatedTarget)) dismiss();
        }}
      >
        <Lens size={17} />
        <input
          autoFocus={!query}
          type="search"
          role="combobox"
          aria-expanded={!!choices.length}
          aria-controls={choices.length ? "catalog-options" : undefined}
          aria-activedescendant={active >= 0 ? "catalog-option-" + active : undefined}
          aria-autocomplete="list"
          aria-label="Search catalog"
          placeholder="Songs, artists, albums and more"
          value={value}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            setActiveKey("");
            setValue(e.target.value);
            setFocused(true);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              dismiss();
              return;
            }
            if (!choices.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const delta = e.key === "ArrowDown" ? 1 : -1;
              const next = active < 0 ? (delta > 0 ? 0 : choices.length - 1)
                : (active + delta + choices.length) % choices.length;
              setActiveKey(choiceKey(choices[next]));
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
          <div
            className="suggestions vy-pane"
            id="catalog-options"
            role="listbox"
            onMouseDown={(e) => e.preventDefault()}
          >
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
                  id={"catalog-option-" + i}
                  role="option"
                  aria-selected={active === i}
                  type="button"
                  key={choiceKey(r)}
                  onClick={() => choose(r)}
                >
                  {item ? (
                    <>
                      {"kind" in item && item.kind === "artist" ? <SuggestionPortrait item={item} /> : <Art item={item} size={42} />}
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
                {filter === f && <motion.span className="filter-pill" layoutId="search-filter" transition={selectionSpring} />}
                {f === "saavn" ? "JioSaavn" : f}
              </button>
            ))}
          </div>
          {correction && (
            <button type="button" onClick={() => submit(correction, filter)}>
              <small>Did you mean <u>{correction}</u>?</small>
            </button>
          )}
          {pages.some(page => page.stale) && (
            <small role="status">Showing cached results</small>
          )}
          {results.isPending ? (
            <LoadingMusic />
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
                          <Tracks playbackTracks={tracks} tracks={otherSongs.slice(0, 4)} />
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
                  <Tracks playbackTracks={tracks} tracks={otherSongs.slice(top.length ? 4 : 0)} />
                </>
              )}
              {(["versions", "related", "lyrics"] as const).map(section => {
                const group = rows.flatMap(row => row.kind === "track" && row.section === section ? [row.track] : []);
                return group.length > 0 && (
                  <section key={section}>
                    <h2>{{ versions: "Other versions", related: "Related songs", lyrics: "Lyrics matches" }[section]}</h2>
                    <Tracks tracks={group} playbackTracks={tracks} />
                  </section>
                );
              })}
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
