import { motion } from "motion/react";
import { selectionSpring, useDesktopSalon } from "./motion";
import { DesktopSurfaceGlass } from "./OpticalGlass";
import { LoadingMusic } from "./LoadingMusic";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { searchRows } from "@/lib/searchRows";
import { editorialChoices, editorialTitle, resultItem, type EditorialChoice } from "@/lib/editorialSearch";
import { useState, useEffect, useRef, useMemo } from "react";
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
];
function useResults(query: string, filter: SearchFilter) {
  return useInfiniteQuery({
    queryKey: ["ytm-search-v2", navigator.language, "results", query, filter],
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

function EditorialSearchRow({choice}:{choice:Extract<EditorialChoice,{kind:"result"}>}) {
  const item=resultItem(choice.row);
  return <>
    <span className="editorial-result-art" data-round={choice.row.kind==="browse"&&choice.row.item.kind==="artist"}>
      <Art item={{id:item.id,title:item.title,thumb:item.thumb,kind:choice.row.kind==="browse"?choice.row.item.kind:"song"}} size={48}/>
    </span>
    <span className="editorial-result-copy">
      <strong>{choice.title}{"explicit" in item&&item.explicit&&<sup className="explicit">E</sup>}</strong>
      <small>{choice.subtitle}</small>
    </span>
  </>;
}

export function Search({ children }: { children: React.ReactNode }) {
  const params = new URLSearchParams(location.search);
  const query = params.get("q")?.trim() || "";
  const filter = filters.find((f) => f === params.get("filter")) || "all";
  const [value, setValue] = useState(query);
  const [draft, setDraft] = useState("");
  const [richDraft,setRichDraft]=useState("");
  const [focused, setFocused] = useState(false);
  const searchForm = useRef<HTMLFormElement>(null);
  const searchPopup=useRef<HTMLDivElement>(null);
  const desktop=useDesktopSalon();
  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.has("filter") && url.searchParams.get("filter") !== filter) {
      url.searchParams.set("filter",filter);
      history.replaceState(history.state,"",url);
    }
  },[filter,query]);
  useEffect(() => {
    setValue(query);
    setDraft("");
  }, [query]);
  const term = value.trim();
  useEffect(() => {
    if (!focused || term === query || term.length < 2) return;
    const timer = setTimeout(() => setDraft(term), 165);
    return () => clearTimeout(timer);
  }, [focused, term, query]);
  // Detach immediately so React Query aborts during the next debounce.
  const currentDraft = focused && draft === term && draft !== query ? draft : "";
  const suggestions = useQuery({
    queryKey: ["ytm-search-v2", navigator.language, "suggest", currentDraft],
    enabled: !!currentDraft,
    queryFn: ({ signal }) => api.suggest(currentDraft, signal),
    staleTime: 600000,
    retry: false,
  });
  // Native completions appear first; richer metadata has its own short
  // dwell and abortable query. A stale prefix can never populate this list.
  useEffect(()=>{
    if(!desktop||!currentDraft)return;
    const timer=window.setTimeout(()=>setRichDraft(currentDraft),150);
    return ()=>clearTimeout(timer);
  },[desktop,currentDraft]);
  const previewTerm=desktop&&currentDraft&&richDraft===currentDraft?richDraft:"";
  const preview=useQuery({
    queryKey:["ytm-search-v2",navigator.language,"rich-preview",previewTerm],
    enabled:!!previewTerm,
    queryFn:({signal})=>api.typeahead(previewTerm,signal),
    staleTime:300_000,retry:false,
  });
  function dismiss() {
    setFocused(false);
    setDraft("");
    setRichDraft("");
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
  const choices=useMemo(()=>editorialChoices(value,currentDraft,suggestions.data?.items??[],previewTerm?preview.data?.rows??[]:[],desktop?3:6),
    [value,currentDraft,suggestions.data,previewTerm,preview.data,desktop]);
  const activate=(choice:EditorialChoice)=>{
    if(choice.kind==="completion"){submit(choice.text);return;}
    dismiss();
    const row=choice.row;
    if(row.kind==="browse"){go(hrefFor(row.item.kind,row.item.id)||"/browse");return;}
    // A rich suggestion opens the exact catalog record; it does not
    // fetch audio or automatically start playback while searching.
    go("/t/"+encodeURIComponent(row.track.id));
  };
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
      <Autocomplete.Root items={choices} itemToStringValue={editorialTitle} filter={null} value={value}
        open={focused && term !== query && term.length >= 2 && !!choices.length}
        autoHighlight={false} keepHighlight
        onValueChange={(text,details) => {
          // Item.onClick handles mouse and keyboard activation with its
          // typed identity, even two recordings with the same displayed title.
          if(details.reason==="item-press")return;
          setValue(text);setFocused(true);
        }}
        onOpenChange={(open,details) => {
          if (!open && ["escape-key","outside-press","focus-out","close-press"].includes(details.reason)) dismiss();
        }}
      >
        <form ref={searchForm} role="search" data-glass-host={desktop?true:undefined} data-vy-material={desktop?"search-field":undefined} className="vy-query" onSubmit={e => {e.preventDefault();submit(value);}}>
          <DesktopSurfaceGlass kind="search-field" hostRef={searchForm}/><Lens size={19} />
          <Autocomplete.Input autoFocus={!query} type="search" aria-label="Search catalog"
            placeholder="Search songs, artists, albums" onFocus={() => setFocused(true)} />
          {value && <button type="button" aria-label="Clear search" onClick={() => {setValue("");submit("");}}><X size={16}/></button>}
        </form>
        <Autocomplete.Portal>
          <Autocomplete.Positioner anchor={searchForm} align="start" className="menu-anchor crystal-search-anchor" sideOffset={3}>
            <Autocomplete.Popup ref={searchPopup} data-glass-host data-vy-material={desktop?"search-menu":undefined} className="suggestions shared-salon-surface crystal-search-suggestions">
              <DesktopSurfaceGlass kind="search-menu" hostRef={searchPopup}/>
              <Autocomplete.List className="crystal-search-list" aria-label="Catalog suggestions">
                {(choice:EditorialChoice) => <Autocomplete.Item key={choice.key} value={choice}
                  onClick={()=>activate(choice)} className={choice.kind==="completion"?"editorial-completion":"editorial-result"}>
                  {choice.kind==="completion"?<><Lens size={15}/><span>{choice.text}</span></>:<EditorialSearchRow choice={choice}/>}
                </Autocomplete.Item>}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      </Autocomplete.Root>
      {currentDraft && suggestions.isError && <button onClick={()=>suggestions.refetch()}>Suggestions unavailable. Retry</button>}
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
                {f}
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
