import { ChevronLeft } from "@/components/icons/SfIcons";
import { Search } from "./Search";
import { Artist } from "./Artist";
import { Status } from "./Catalog";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { GlassButton } from "@/experience/Glass";
import { api } from "@/lib/api";
import { playerStore as p } from "@/store/player";
import type { ArtistPage, Card, Track, GenreCategory } from "@/lib/types";
import { genreTone, limitGenrePreview } from "@/lib/genrePreviews";
import { Actions, ArtistLinks, Art, go, Shelf, Tracks } from "./Music";

function GenreTile({category}:{category:GenreCategory}) {
  const ref=useRef<HTMLButtonElement>(null);
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    if(category.thumb||visible||!ref.current)return;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}
    },{rootMargin:"60px"});
    observer.observe(ref.current);return ()=>observer.disconnect();
  },[category.thumb,visible]);
  const preview=useQuery({
    queryKey:["genre-preview",category.params],
    enabled:visible&&!category.thumb,
    queryFn:({signal})=>limitGenrePreview(()=>api.genrePlaylists(category.params,signal),signal),
    staleTime:3600_000,retry:false,
  });
  const art=category.thumb||preview.data?.items.find(item=>item.thumb)?.thumb;
  return <button ref={ref} className="editorial-genre" style={{backgroundColor:genreTone(category.label)}}
    data-genre-poster={!!art} onClick={()=>go("/genre/"+encodeURIComponent(category.params)+"/"+encodeURIComponent(category.label))}>
    {art&&<span className="editorial-genre-art" aria-hidden="true"><Art item={{id:category.params,title:category.label,thumb:art,kind:"playlist"}} size={240}/></span>}
    <strong>{category.label}</strong>
  </button>;
}

function Browse() {
  const q = useQuery({ queryKey: ["genres"], queryFn: api.genres });
  const charts = useQuery({ queryKey: ["charts"], queryFn: api.charts });
  return (
    <>
      <h2>Genres</h2>
      {!q.data ? (
        <Status error={q.isError} retry={q.refetch} />
      ) : (
        <div className="vy-genres">
          {(q.data.categories || []).map(c=><GenreTile key={c.params} category={c}/>)}
        </div>
      )}
      <Shelf title="Charts" items={charts.data?.items || []} />
      <Tracks tracks={charts.data?.tracks || []} numbered />
    </>
  );
}
interface Detail {
  genre?: string;
  copyright?: string;
  label?: string;
  versions?: Card[];
  description?: string | null;
  year?: string | null;
  artists?: { name: string; id?: string | null }[];
  title: string;
  subtitle?: string | null;
  thumb?: string | null;
  tracks: Track[];
  partial?: boolean;
  sections?: { title: string; items: Card[] }[];
}
async function detail(
  kind: string,
  id: string,
  label: string,
): Promise<Detail> {
  if (kind === "album") return api.album(id);
  if (kind === "playlist") return api.playlist(id);
  if (kind === "genre") {
    const g = await api.genrePlaylists(id);
    return {
      title: label,
      tracks: [],
      sections: g.sections?.length
        ? g.sections
        : [{ title: "Playlists", items: g.items }],
    };
  }
  const r = await fetch("/api/track?id=" + encodeURIComponent(id));
  if (!r.ok) throw Error("Track unavailable");
  const t: Track = await r.json();
  if (!t.title) throw Error("Track unavailable");
  return {
    title: t.title,
    thumb: t.thumb,
    tracks: [t],
    subtitle: t.artists.join(", "),
  };
}
function Related({ artistId, id }: { artistId: string; id: string }) {
  const { data } = useQuery({
    queryKey: ["artist", artistId],
    queryFn: ({ signal }) => api.artist(artistId, signal),
    retry: false,
    staleTime: 600000,
  });
  if (!data?.name) return null;
  return (
    <>
      <Shelf
        title={"More by " + data.name}
        items={(data.discography || [])
          .filter((item) => item.id !== id)
          .slice(0, 12)
          .map((item) => ({ ...item, kind: "album" }))}
      />
      <Shelf
        title="Similar Artists"
        items={(data.similar || []).map((item) => ({
          ...item,
          kind: "artist",
        }))}
      />
    </>
  );
}
function Collection({
  kind,
  id,
  label,
}: {
  kind: string;
  id: string;
  label: string;
}) {
  const cache = useQueryClient();
  const q = useQuery({
    queryKey: ["detail", kind, id],
    queryFn: () => detail(kind, id, label),
  });
  const full = useQuery({
    queryKey: ["detail", kind, id, "full"],
    queryFn: () => api.playlist(id, true),
    enabled: kind === "playlist" && !!q.data?.partial,
  });
  const openingTrack = q.data?.tracks?.[0];
  useEffect(() => {
    if (kind === "playlist" && openingTrack && !p.playing &&
        !matchMedia("(prefers-reduced-data: reduce)").matches &&
        !(navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData)
      p.prefetch(openingTrack, true);
  }, [kind, openingTrack]);
  if (!q.data) return <Status error={q.isError} retry={q.refetch} />;
  const d: Detail = q.data.partial && full.data ? full.data : q.data;
  const credits = d.artists?.length
    ? d.artists.map((a) => a.name)
    : kind === "album"
      ? d.tracks[0]?.artists.filter((name) =>
          d.tracks.every((track) => track.artists.includes(name)),
        )
      : undefined;
  const first = d.tracks[0];
  const owner =
    kind === "album"
      ? cache
          .getQueriesData<ArtistPage>({ queryKey: ["artist"] })
          .find(
            ([, artist]) =>
              artist?.discography?.some((release) => release.id === id) &&
              (!credits?.length || credits.includes(artist.name)),
          )
      : undefined;
  const artistId =
    d.artists?.[0]?.id ||
    (first && credits?.length
      ? first.artistIds?.[first.artists.indexOf(credits[0])]
      : undefined) ||
    (typeof owner?.[0][1] === "string" ? owner[0][1] : undefined);
  const minutes = Math.round(
    d.tracks.reduce((n, t) => n + (t.duration || 0), 0) / 60,
  );
  const meta = [
    d.genre,
    d.year,
    d.tracks.length
      ? d.tracks.length + " song" + (d.tracks.length === 1 ? "" : "s")
      : null,
    minutes ? minutes + " min" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <button
        className="vy-back"
        onClick={() => (history.state?.vy ? history.back() : go("/"))}
      >
        <ChevronLeft size={16} /> Back
      </button>
      <header className="vy-detail">
        {d.thumb && (
          <div className="vy-poster">
            <Art item={{ id, kind, title: d.title, thumb: d.thumb }} size={600} />
          </div>
        )}
        <div>
          <h1>{d.title}</h1>
          {credits?.length ? (
            <div className="album-artist">
              <ArtistLinks
                names={credits}
                ids={credits.map(
                  (name, i) =>
                    d.artists?.[i]?.id ||
                    d.tracks
                      .map((t) => t.artistIds?.[t.artists.indexOf(name)])
                      .find(Boolean) ||
                    (owner?.[1]?.name === name
                      ? (owner[0][1] as string)
                      : undefined),
                )}
              />
            </div>
          ) : (
            kind !== "album" && <p>{d.subtitle}</p>
          )}
          <small>{meta}</small>
          {d.description && (
            <details className="album-notes">
              <summary>About this release</summary>
              <p>{d.description}</p>
            </details>
          )}
          <Actions tracks={d.tracks} collection />
        </div>
      </header>
      {kind === "playlist" && q.data.partial && full.isFetching &&
        <p role="status">Loading the rest of the playlist…</p>}
      {kind === "playlist" && q.data.partial && full.isError &&
        <button className="load-more" onClick={() => full.refetch()}>Retry loading remaining songs</button>}
      {kind !== "genre" && !d.tracks.length && !full.isFetching && !full.isError &&
        <p role="status" className="vy-empty">No songs are available for this release.</p>}
      <Tracks tracks={d.tracks} playlist={kind === "playlist"} numbered={kind === "album"} />
      {(d.label || d.copyright) && (
        <p>
          {d.label} {d.copyright}
        </p>
      )}
      <Shelf title="Other Versions" items={d.versions || []} />
      {kind === "album" && artistId && <Related artistId={artistId} id={id} />}
      {d.sections?.map((s, i) => (
        <Shelf key={i} title={s.title} items={s.items} />
      ))}
    </>
  );
}
function Resolve({ kind }: { kind: string }) {
  const search = location.search;
  const q = useQuery({
    queryKey: ["resolve", kind, search],
    queryFn: async () => {
      const res = await fetch("/api/" + kind + "/resolve" + search);
      if (!res.ok) throw Error("Unavailable");
      return (await res.json()).id as string;
    },
    retry: false,
  });
  useEffect(() => {
    if (q.data) {
      history.replaceState(
        history.state,
        "",
        "/" + kind + "/" + encodeURIComponent(q.data),
      );
      window.dispatchEvent(new Event("vy-route"));
    }
  }, [kind, q.data]);
  return <Status error={q.isError} retry={q.refetch} />;
}
import { useEffect, useRef, useState } from "react";
export default function Library({ path }: { path: string }) {
  const [, kind, id = "", label = ""] = path.split("/");
  if (id === "resolve" && ["album", "artist"].includes(kind))
    return <Resolve kind={kind} />;
  if (kind === "search")
    return (
      <Search>
        <Browse />
      </Search>
    );
  if (kind === "artist" && id)
    return <Artist key={id} id={decodeURIComponent(id)} />;
  if (kind === "browse")
    return (
      <>
        <h1>Browse</h1>
        <Browse />
      </>
    );
  if (kind === "favorites" || kind === "queue") {
    const queue = kind === "queue";
    const tracks = queue ? p.queue : p.favorites;
    return (
      <>
        <h1>{queue ? "Queue" : "Favorites"}</h1>
        {tracks.length ? (
          <>
            <Actions tracks={tracks} />
            {queue && (
              <GlassButton onClick={() => { if (tracks.length <= 2 || confirm("Clear the queue?")) p.clearQueue(); }}>
                Clear queue
              </GlassButton>
            )}
            <Tracks tracks={tracks} queue={queue} />
          </>
        ) : (
          <p>
            {queue
              ? "Select a song to start your queue."
              : "Tap the star on a song to save it here."}
          </p>
        )}
      </>
    );
  }
  if (id && ["playlist", "album", "genre", "t"].includes(kind))
    return (
      <Collection
        kind={kind}
        id={decodeURIComponent(id)}
        label={decodeURIComponent(label)}
      />
    );
  return <p>Page not found</p>;
}
