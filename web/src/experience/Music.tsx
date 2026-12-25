import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { api } from "@/lib/api";
import { RailControls } from "./RailControls";
import { useDesktopSalon } from "./motion";
import { useQueueReorder } from "./QueueReorder";
import { useEffect, useLayoutEffect, lazy, Suspense, useState, Fragment, useRef } from "react";
const LongList = lazy(() => import("./LongList"));

import {
  ListEnd, Share, Ellipsis,
  Star,
  Music2,
  Play,
  Shuffle,
  X,
  ArrowUp,
  ArrowDown,
  QueueGrip,
} from "@/components/icons/SfIcons";

import {
  artistLink,
  cardKind,
  hrefFor,
  formatDuration,
} from "@/components/music/links";
import { artworkSources, isVideoThumbnail, ownsArtwork } from "@/lib/artwork";
import { getCachedArtwork, subscribeArtwork, warmTrackArtwork } from "@/lib/artworkCache";
import { playerStore as p, trackArtwork } from "@/store/player";
import type { Track, Card } from "@/lib/types";
import { tap } from "./haptics";

import { go } from "./navigate";
export { go };

function warmArtist(id?: string | null) {
  if (id)
    void queryClient.prefetchQuery({
      queryKey: ["artist", id, "preview"],
      queryFn: ({ signal }) => api.artistPreview(id, signal),
      retry: false,
    });
}
export function artistHover(id?: string) {
  if (!id) return {};
  let timer: number;
  return {
    onPointerEnter: (event: React.PointerEvent) => {
      const target = event.currentTarget;
      warmArtist(id);
      timer = window.setTimeout(() => {
        if (!target.isConnected || !target.matches(":hover")) return;
        void queryClient.prefetchQuery({
          queryKey: ["artist", id],
          queryFn: ({signal}) => api.artist(id, signal),
          retry: false,
        });
      }, 80);
    },
    onPointerLeave: () => clearTimeout(timer),
  };
}
import { artistCredits, splitArtists } from "@/lib/credits";
export function ArtistLinks({
  names,
  ids,
}: {
  names: string[];
  ids?: (string | null | undefined)[];
}) {
  return (
    <span className="credit-links" title={names.join(", ")}>
      {names.flatMap((raw, i) => splitArtists(raw).map((name, j) => ({
        name, id: j ? null : ids?.[i],
      }))).map(({name, id}, i) => {
        const href = artistLink(id, name);
        return (
          <Fragment key={i}>
            {i > 0 ? ", " : null}
            {href ? (
              <a
                className="artist-link"
                onPointerEnter={() => warmArtist(id)}
                onFocus={() => warmArtist(id)}
                href={href}
                onClick={(event) => {
                  event.stopPropagation();
                  if (
                    event.metaKey ||
                    event.altKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.button !== 0
                  )
                    return;
                  event.preventDefault();
                  if (p.fullscreen) p.setFullscreen(false);
                  go(href);
                }}
              >
                {name}
              </a>
            ) : (
              name
            )}
          </Fragment>
        );
      })}
    </span>
  );
}
export function Credits({ track: t }: { track: Track }) {
  const credits = artistCredits(t);
  return (
    <span className="track-credits">
      <ArtistLinks
        names={credits.map(c => c.name)}
        ids={credits.map(c => c.id)}
      />
    </span>
  );
}
export function SuggestionPortrait({item}: {item: Card}) {
  const portrait = useQuery({
    queryKey: ["artist-images", item.id, item.title],
    queryFn: ({signal}) => api.artistImages(item.title, item.id, signal),
    enabled: !item.thumb,
    staleTime: 86400000, retry: false,
  });
  return <Art item={{...item, thumb: item.thumb || portrait.data?.images?.[0]}} size={42} />;
}

export function Art({
  item,
  size = 212,
}: {
  item: Track | Card;
  size?: number;
}) {
  const [decoded, setDecoded] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [, bump] = useState(0);
  const original = "artists" in item ? ownsArtwork(item) : item.kind === "playlist";
  const needsUpgrade = "artists" in item && !original && isVideoThumbnail(item.thumb);
  useEffect(() => {
    if (!needsUpgrade) return;
    if (!getCachedArtwork(item)) void warmTrackArtwork(item);
    return subscribeArtwork(() => bump((n) => n + 1));
  }, [needsUpgrade, item]);
  const url = (original || !("artists" in item) ? item.thumb : trackArtwork(item)) || "";
  const src = artworkSources(
    url,
    size,
    item.thumb,
    "source" in item && item.source === "yt" ? item.id : undefined,
    original,
  ).find((candidate) => !failed.includes(candidate));
  const compact = size === 900 && src && src !== decoded
    ? artworkSources(url, 120, item.thumb, "source" in item && item.source === "yt" ? item.id : undefined, original)[0]
    : undefined;
  return src ? (
    <>
      {compact && compact !== src && <img className="art-placeholder" src={compact} alt="" referrerPolicy="no-referrer" />}
      <img
        onLoad={size === 900 ? event => {
          const image = event.currentTarget;
          void image.decode().then(() => setDecoded(src), () => {});
        } : undefined}
        referrerPolicy="no-referrer"
        decoding="async"
        fetchPriority={size >= 500 ? "high" : "auto"}
        loading={size >= 500 ? "eager" : "lazy"}
        src={src}
        alt=""
        onError={() => setFailed((old) => [...old, src])}
      />
    </>
  ) : (
    <Music2 />
  );
}
import Menu, { TrackContext } from "./TrackMenu";
export function TrackMenu({ track }: { track: Track }) {
  return (
    <Suspense
      fallback={
        <button disabled aria-label="Loading options">
          <Ellipsis />
        </button>
      }
    >
      <Menu track={track} />
    </Suspense>
  );
}
export function hoverWarm(track: Track) {
  let timer = 0;
  return {
    onPointerEnter: () => {
      timer = window.setTimeout(() => p.prefetch(track), 70);
    },
    onPointerLeave: () => clearTimeout(timer),
  };
}
export function Tracks({
  tracks, playbackTracks,
  queue = false,
  numbered = false, initialScroll = 0, playlist = false, studioQueue=false,
}: {
  tracks: Track[];
  playbackTracks?: Track[];
  queue?: boolean;
  numbered?: boolean; initialScroll?: number; playlist?: boolean; studioQueue?:boolean;
}) {
  const wide=useDesktopSalon();
  const draggable=queue&&wide;
  const drag=useQueueReorder(draggable);
  const [removed, setRemoved] = useState<{track:Track; index:number; queue:Track[]}>();
  useLayoutEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(undefined), 5000);
    return () => clearTimeout(timer);
  }, [removed]);
  const undo = removed && removed.queue === tracks && <button className="undo-remove" onClick={() => {
    p.restoreQueueItem(removed.track, removed.index);
    setRemoved(undefined);
  }}>Undo remove</button>;
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = initialScroll; }, []);
  const count = (value: Track["playCount"]) =>
    parseFloat(String(value || 0).replaceAll(",", "")) *
    ({ k: 1e3, m: 1e6, b: 1e9 }[String(value).trim().slice(-1).toLowerCase()] ||
      1);
  const mostPlayed = numbered
    ? tracks.reduce<Track["playCount"]>(
        (best, t) => (count(t.playCount) > count(best) ? t.playCount : best),
        0,
      )
    : 0;
  // Preserve the actual occurrence identity when two tracks share an id.
  // Referentially distinct entries keep their keys even after a drag.
  const queueIdentity=useRef<{track:Track;key:string}[]>([]);
  const queueSerial=useRef(0);
  const byObject=new Map<Track,number[]>(),byId=new Map<string,number[]>();
  for(let i=queueIdentity.current.length-1;i>=0;i--){
    const entry=queueIdentity.current[i]!;
    const sameObject=byObject.get(entry.track)||[];sameObject.push(i);byObject.set(entry.track,sameObject);
    const sameId=byId.get(entry.track.id)||[];sameId.push(i);byId.set(entry.track.id,sameId);
  }
  const used=new Set<number>();
  const take=(indices:number[]|undefined)=>{
    while(indices?.length){const i=indices.pop()!;if(!used.has(i)){used.add(i);return i;}}
    return undefined;
  };
  const exact=queue?tracks.map(track=>take(byObject.get(track))):[];
  const queueRows=queue?tracks.map((track,index)=>{
    const same=exact[index]??take(byId.get(track.id));
    if(same!==undefined)return {track,key:queueIdentity.current[same]!.key};
    return {track,key:"queue-entry-"+queueSerial.current++};
  }):[];
  queueIdentity.current=queueRows;
  const queueKeys=queue?queueRows.map(entry=>entry.key):undefined;
  const row = (t: Track, i: number) => (
    <TrackContext track={t} key={queueKeys?.[i] ?? t.id + "-" + i}>
    <div
      data-popular={numbered && !!t.playCount && t.playCount === mostPlayed}
      className="track-row"
      {...(draggable?{}:hoverWarm(t))}
      data-queue-index={draggable?i:undefined}
      data-queue-dragging={drag.active?.from===i?"true":undefined}
      data-queue-target={drag.active?.to===i&&drag.active.from!==i?(i>drag.active.from?"after":"before"):undefined}
      aria-current={queue && p.index === i ? "true" : undefined}
      data-queue={queue} data-playlist={playlist}
      data-current={queue ? p.index === i : p.current?.id === t.id}
    >
      <div className="vy-info">
        <button
          className="play-row"
          onPointerDown={() => p.prefetch(t)}
          onFocus={(e) => {
            if (e.currentTarget.matches(":focus-visible")) p.prefetch(t);
          }}
          aria-label={"Play " + t.title}
          onClick={() => {
            tap();
            if (queue) p.jump(i);
            else if (playbackTracks) p.playQueue(playbackTracks, playbackTracks.indexOf(t));
            else p.playQueue(tracks, i);
            if (t.isVideo || t.mvVideoId === t.id) p.setFullscreen(true);
          }}
        />
        {playlist && <span className="row-index">{i+1}</span>}
        {numbered ? (
          <span className="track-number">{t.trackNumber || i + 1}</span>
        ) : (
          <span className="vy-cover">
            <Art item={t} size={56} />
          </span>
        )}
        <span>
          <strong>
            {(queue ? p.index === i : p.current?.id === t.id) && <span className="playing-indicator" role="img" aria-label="Current song"><i/><i/><i/></span>}
            {t.title} {t.explicit && <sup className="explicit">E</sup>}
          </strong>
          <small>
            {t.lyricMatch && <><b className="lyrics-match">Lyrics Match</b> {t.lyricMatch} · </>}
            <Credits track={t} />{" "}
            {t.playCount && (
              <span className="plays"> · {t.playCount} plays</span>
            )}
          </small>
        </span>
      </div>
      {playlist && <span className="row-album">{typeof t.album === "string" ? t.album : t.album?.title}</span>}
      {queue && (
        <>
          {draggable?<button type="button" className="queue-grab" aria-label={"Reorder "+t.title} title="Hold and drag, or use arrow keys" onPointerDown={event=>drag.begin(event,i)} onKeyDown={event=>drag.keyboard(event,i)} onClick={event=>{event.preventDefault();event.stopPropagation();}}><QueueGrip/></button>:null}
          <button
            aria-label="Move up"
            disabled={!i}
            onClick={() => p.moveInQueue(i, i - 1)}
          >
            <ArrowUp />
          </button>
          <button
            aria-label="Move down"
            disabled={i === tracks.length - 1}
            onClick={() => p.moveInQueue(i, i + 1)}
          >
            <ArrowDown />
          </button>
          <button aria-label="Remove" disabled={i === p.index} onClick={() => { p.removeFromQueue(i); setRemoved({track:t,index:i,queue:p.queue}); }}>
            <X />
          </button>
        </>
      )}
      <button
        aria-label="Favorite track"
        aria-pressed={p.isFavorite(t.id)}
        onClick={() => {
          tap();
          p.toggleFavorite(t);
        }}
      >
        <Star selected={p.isFavorite(t.id)} />
      </button>
      <small>{formatDuration(t.duration)}</small>
      <TrackMenu track={t} />
    </div>
    </TrackContext>
  );
  if (tracks.length > 40)
    return (
      <Suspense fallback={<p>Loading tracks…</p>}>
        {undo}{draggable&&<span className="sr-only" role="status">{drag.announcement}</span>}
        <LongList
          initialScroll={initialScroll} height={queue&&studioQueue?66:playlist || queue ? 48 : 50}
          keys={queueKeys} count={tracks.length}
          row={(i) => row(tracks[i], i)}
        />
      </Suspense>
    );
  return (
    <>
      {undo}{draggable&&<span className="sr-only" role="status">{drag.announcement}</span>}
      <div className="vy-list" ref={list}>
        {tracks.map(row)}
      </div>
      <RailControls chart rail={list} title="songs" />
    </>
  );
}
export function Shelf({
  title,
  items,
}: {
  title: string;
  items: (Card | Track)[];
}) {
  const list = useRef<HTMLDivElement>(null);
  const [expanded,setExpanded] = useState(() => {
    const shelf = history.state?.shelf;
    return shelf?.title === title && !!shelf.expanded;
  });
  useLayoutEffect(() => {
    const shelf = history.state?.shelf;
    if (!list.current || shelf?.title !== title) return;
    const item = items.findIndex(item => item.id === shelf.id);
    if (item < 0) return;
    list.current.scrollLeft = shelf.left;
    list.current.children[item]?.querySelector("button")?.focus({preventScroll:true});
    history.replaceState({...history.state, shelf:undefined}, "");
  }, [title,items]);
  if (!items.length) return null;
  return (
    <section
      className="music-shelf" data-expanded={expanded}
      data-video={items.some((i) => "mvVideoId" in i && !!i.mvVideoId)}
      data-artists={items.every((i) => "kind" in i && i.kind === "artist")}
    >
      <h2><button className="song-disclosure" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{title} <span aria-hidden>{expanded?"⌄":"›"}</span></button></h2>
      {!expanded && <RailControls rail={list} title={title} />}
      <div ref={list} className="vy-shelf">
        {items.map((item, i) => (
          <div
            className="shelf-item"
            {...("artists" in item ? hoverWarm(item) : {})}
            key={item.id + i}
          >
            <button
              {...("kind" in item && item.kind === "artist" ? artistHover(item.id) : {})}
              aria-label={item.title}
              onPointerDown={() => {
                if ("artists" in item) p.prefetch(item);
                else if (item.kind === "artist") warmArtist(item.id);
              }}
              onClick={() => {
                if ("artists" in item) {
                  p.playQueue([item]);
                  if (item.isVideo || item.mvVideoId === item.id) p.setFullscreen(true);
                  return;
                }
                history.replaceState({...history.state, shelf:{
                  title, expanded, id:item.id, left:list.current?.scrollLeft ?? 0
                }}, "");
                go(
                  hrefFor(cardKind(item), item.id) ||
                    "/playlist/" + encodeURIComponent(item.id),
                );
              }}
            >
              <div
                className="lockup-frame"
                data-artist={"kind" in item && item.kind === "artist"}
              >
                <Art item={item} />
              </div>
              <strong>{item.title}</strong>
            </button>
            {"artists" in item && <div className="shelf-actions">
              <button aria-label={"Play " + item.title} onClick={() => {
                p.playQueue([item]);
                if (item.isVideo || item.mvVideoId === item.id) p.setFullscreen(true);
              }}><Play /></button>
              <TrackMenu track={item} />
            </div>}
            <small>
              {"artists" in item ? <Credits track={item} /> : item.subtitle}
            </small>
          </div>
        ))}
      </div>
    </section>
  );
}
export function Actions({
  tracks,
  index = 0, collection = false,
}: {
  tracks: Track[];
  index?: number; collection?: boolean;
}) {
  if (!tracks.length) return null;
  return (
    <div className="vy-buttons">
      <button
        className="play-album"
        onClick={() => {
          tap();
          p.playQueue(tracks, index);
        }}
      >
        Play <Play size={16} />
      </button>
      <button
        aria-label="Shuffle"
        className="shuffle-album"
        onClick={() =>
          p.playQueue(tracks, Math.floor(Math.random() * tracks.length), {
            shuffle: true,
          })
        }
      >
        <Shuffle size={19} /> {collection && <span>Shuffle</span>}
      </button>
      {collection && <>
        <button className="share-collection" title="Copy link" aria-label="Copy link" onClick={async () => {
          try {
            await navigator.clipboard.writeText(location.href);
            p.showToast("Link copied");
          } catch { p.showToast("Could not copy link"); }
        }}><Share /></button>
        <button title="Add all to queue" aria-label="Add all to queue" onClick={() => {
          p.enqueueAll(tracks);
          p.showToast("Added to queue");
        }}><ListEnd /></button>
      </>}
    </div>
  );
}
