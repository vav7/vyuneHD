import { queryClient } from "@/lib/queryClient";
import { api } from "@/lib/api";
import { RailControls } from "./RailControls";
import { lazy, Suspense, useState, Fragment, useRef } from "react";
const LongList = lazy(() => import("./LongList"));

import {
  Ellipsis,
  Star,
  Music2,
  Play,
  Shuffle,
  X,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { GlassButton } from "@/experience/Glass";

import {
  artistLink,
  cardKind,
  hrefFor,
  formatDuration,
} from "@/components/music/links";
import { artworkSources } from "@/lib/artwork";
import { playerStore as p, thumbCandidates } from "@/store/player";
import type { Track, Card } from "@/lib/types";
import { tap } from "./haptics";

export function go(url: string) {
  if (url !== location.pathname + location.search)
    history.pushState({ vy: true }, "", url);
  window.dispatchEvent(new Event("vy-route"));
}

function warmArtist(id?: string | null) {
  if (id?.startsWith("UC"))
    void queryClient.prefetchQuery({
      queryKey: ["artist", id, "preview"],
      queryFn: ({ signal }) => api.artistPreview(id, signal),
      retry: false,
    });
}
export function ArtistLinks({
  names,
  ids,
}: {
  names: string[];
  ids?: (string | null | undefined)[];
}) {
  return (
    <span className="credit-links" title={names.join(", ")}>
      {names.map((name, i) => {
        const id = ids?.[i];
        const href = artistLink(id?.startsWith("UC") ? id : null, name);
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
export function Art({
  item,
  size = 212,
}: {
  item: Track | Card;
  size?: number;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const url = ("artists" in item ? thumbCandidates(item)[0] : item.thumb) || "";
  const src = artworkSources(
    url,
    size,
    item.thumb,
    "source" in item && item.source === "yt" ? item.id : undefined,
  ).find((candidate) => !failed.includes(candidate));
  return src ? (
    <img
      referrerPolicy="no-referrer"
      decoding="async"
      fetchPriority={size >= 500 ? "high" : "auto"}
      loading={size >= 500 ? "eager" : "lazy"}
      src={src}
      alt=""
      onError={() => setFailed((old) => [...old, src])}
    />
  ) : (
    <Music2 />
  );
}
const Menu = lazy(() => import("./TrackMenu"));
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
export function Tracks({
  tracks,
  queue = false,
  numbered = false,
}: {
  tracks: Track[];
  queue?: boolean;
  numbered?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const row = (t: Track, i: number) => (
    <div
      key={t.id + "-" + i}
      className="track-row"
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
            else p.playQueue(tracks, i);
          }}
        />
        {numbered ? (
          <span className="track-number">{i + 1}</span>
        ) : (
          <span className="vy-cover">
            <Art item={t} size={56} />
          </span>
        )}
        <span>
          <strong>{t.title}</strong>
          <small>
            <ArtistLinks names={t.artists} ids={t.artistIds} />
          </small>
        </span>
      </div>
      {queue && (
        <>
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
          <button aria-label="Remove" onClick={() => p.removeFromQueue(i)}>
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
        <Star fill={p.isFavorite(t.id) ? "currentColor" : "none"} />
      </button>
      <small>{formatDuration(t.duration)}</small>
      <TrackMenu track={t} />
    </div>
  );
  if (tracks.length > 40)
    return (
      <Suspense fallback={<p>Loading tracks…</p>}>
        <LongList
          height={numbered ? 46 : 58}
          count={tracks.length}
          row={(i) => row(tracks[i], i)}
        />
      </Suspense>
    );
  return (
    <>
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
  if (!items.length) return null;
  return (
    <section
      className="music-shelf"
      data-artists={items.every((i) => "kind" in i && i.kind === "artist")}
    >
      <h2>{title}</h2>
      <RailControls rail={list} title={title} />
      <div ref={list} className="vy-shelf">
        {items.map((item, i) => (
          <div className="shelf-item" key={item.id + i}>
            <button
              aria-label={item.title}
              onPointerDown={() => {
                if ("artists" in item) p.prefetch(item);
                else if (item.kind === "artist") warmArtist(item.id);
              }}
              onClick={() => {
                if ("artists" in item) {
                  p.playQueue([item]);
                  return;
                }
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
            <small>
              {"artists" in item ? (
                <ArtistLinks names={item.artists} ids={item.artistIds} />
              ) : (
                item.subtitle
              )}
            </small>
          </div>
        ))}
      </div>
    </section>
  );
}
export function Actions({
  tracks,
  index = 0,
}: {
  tracks: Track[];
  index?: number;
}) {
  if (!tracks.length) return null;
  return (
    <div className="vy-buttons">
      <GlassButton
        material="tinted"
        className="play-album bg-white text-black"
        icon={<Play fill="currentColor" />}
        onClick={() => {
          tap();
          p.playQueue(tracks, index);
        }}
      >
        Play
      </GlassButton>
      <GlassButton
        aria-label="Shuffle"
        className="shuffle-album"
        onClick={() =>
          p.playQueue(tracks, Math.floor(Math.random() * tracks.length), {
            shuffle: true,
          })
        }
      >
        <Shuffle />
      </GlassButton>
    </div>
  );
}
