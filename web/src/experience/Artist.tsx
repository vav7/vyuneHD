import { sizedBanner } from "@/lib/artwork";
import { BannerFilm } from "./BannerFilm";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Info, Play, Shuffle, ChevronLeft } from "lucide-react";
import { api, proxiedImg } from "@/lib/api";

import { Art, go, Shelf, Tracks } from "./Music";
import { playerStore } from "@/store/player";
import { tap } from "./haptics";

// Downsample an already decoded banner. This avoids a second network request,
// video decoder, full-size blur and any cross-origin pixel readback.
function paintWash(
  canvas: HTMLCanvasElement | null,
  source: HTMLImageElement | HTMLVideoElement,
) {
  const out = canvas?.getContext("2d");
  if (!canvas || !out) return;
  const tiny = document.createElement("canvas");
  tiny.width = 12;
  tiny.height = 8;
  const ctx = tiny.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(source, 0, 0, 12, 8);
  out.globalAlpha =
    source instanceof HTMLVideoElement && canvas.dataset.ready ? 0.28 : 1;
  out.filter = "blur(8px) saturate(165%) brightness(150%)";
  out.drawImage(tiny, -24, -24, 144, 112);
  canvas.dataset.ready = "true";
}

export function Artist({ id }: { id: string }) {
  const wash = useRef<HTMLCanvasElement>(null);
  const preview = useQuery({
    queryKey: ["artist", id, "preview"],
    queryFn: ({ signal }) => api.artistPreview(id, signal),
    retry: false,
  });
  const artist = useQuery({
    enabled: !!preview.data?.preview || preview.isError,
    queryKey: ["artist", id],
    queryFn: ({ signal }) => api.artist(id, signal),
  });
  const a = preview.data?.preview
    ? (artist.data ?? preview.data)
    : (preview.data ?? artist.data);
  const art = useQuery({
    queryKey: ["artist-photo", a?.name],
    queryFn: ({ signal }) => api.appleArtist(a!.name, signal),
    enabled: !!a?.name,
    staleTime: (q) => (q.state.data?.transient ? 0 : 86400000),
    refetchInterval: (q) =>
      q.state.data?.transient && q.state.dataUpdateCount < 5 ? 1250 : false,
    retry: false,
  });
  const photo = art.data;
  const [failed, setFailed] = useState<string[]>([]);
  const [info, setInfo] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const width =
    window.innerWidth <= 720 ? 960 : window.innerWidth <= 1600 ? 1440 : 1920;
  const src = [
    // Some motion previews include white pillarboxing. Prefer the uncropped photo.
    photo?.wide,
    photo?.banner,
    photo?.hero,
    a?.thumb,
    photo?.widePreview,
    photo?.preview,
  ]
    .flatMap((s) => (s ? [sizedBanner(s, width), s, proxiedImg(s)] : []))
    .find((s) => !failed.includes(s));

  if (!a)
    return artist.isError ? (
      <button onClick={() => artist.refetch()}>
        Artist unavailable. Retry
      </button>
    ) : (
      <div className="loading-page">Loading artist…</div>
    );
  const songs = a.topSongs || [];
  const releases = (a.discography || []).map((d) => ({ ...d, kind: "album" }));
  const albums = releases.filter((d) => d.type === "Album");
  const singles = releases.filter((d) => d.type !== "Album");
  const newest = [...releases].sort(
    (x, y) => Number(y.year || 0) - Number(x.year || 0),
  )[0];
  const about =
    a.description ||
    [
      a.listeners && a.listeners + " listeners",
      a.subscribers && a.subscribers + " subscribers",
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <article className="artist-page">
      <div className="artist-wash" aria-hidden="true">
        <canvas key={id} ref={wash} width={96} height={64} />
      </div>
      <header className="artist-banner">
        {src && (
          <img
            fetchPriority="high"
            decoding="async"
            onLoad={(event) => paintWash(wash.current, event.currentTarget)}
            referrerPolicy="no-referrer"
            alt=""
            src={src}
            onError={() => setFailed((old) => [...old, src])}
          />
        )}
        {(photo?.wideMotion || photo?.motion) && (
          <BannerFilm
            onFrame={(frame) => paintWash(wash.current, frame)}
            src={photo.wideMotion || photo.motion!}
          />
        )}
        <button
          className="artist-back"
          aria-label="Back"
          onClick={() => (history.state?.vy ? history.back() : go("/"))}
        >
          <ChevronLeft />
        </button>
        <div className="artist-title">
          <div className="artist-credit">
            <h1>{a.name}</h1>
            {(a.listeners || a.subscribers) && (
              <small>
                {a.listeners
                  ? a.listeners + " listeners"
                  : a.subscribers + " subscribers"}
              </small>
            )}
          </div>
          <div className="artist-actions">
            {about && (
              <button
                aria-label="Artist information"
                aria-expanded={info}
                onClick={() => setInfo(!info)}
              >
                <Info />
              </button>
            )}
            {!!songs.length && (
              <>
                <button
                  className="artist-play"
                  aria-label="Play artist"
                  onClick={() => {
                    tap();
                    playerStore.playQueue(songs);
                  }}
                >
                  <Play fill="currentColor" />
                </button>
                <button
                  aria-label="Shuffle artist"
                  onClick={() =>
                    playerStore.playQueue(
                      songs,
                      Math.floor(Math.random() * songs.length),
                      { shuffle: true },
                    )
                  }
                >
                  <Shuffle />
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      {info && <p className="artist-bio">{about}</p>}
      <div className="artist-first" data-split={!!newest && !!songs.length}>
        {newest && (
          <section>
            <h2>Latest Release</h2>
            <button
              className="latest"
              onClick={() => go("/album/" + encodeURIComponent(newest.id))}
            >
              <Art item={newest} size={252} />
              <span>
                <small>{newest.year}</small>
                <strong>{newest.title}</strong>
                <small>{newest.type}</small>
              </span>
            </button>
          </section>
        )}
        {!!songs.length && (
          <section>
            <h2>
              {songs.length > 6 ? (
                <button
                  className="song-disclosure"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  Top Songs <ChevronDown size={18} />
                </button>
              ) : (
                "Top Songs"
              )}
            </h2>
            <div className="artist-songs">
              <Tracks tracks={expanded ? songs : songs.slice(0, 6)} />
            </div>
          </section>
        )}
      </div>
      <Shelf title="Albums" items={albums} />
      <Shelf title="Singles & EPs" items={singles} />
      {a.sections
        ?.filter((s) => !releases.length || !/^albums|^singles/i.test(s.title))
        .map((s, i) => (
          <Shelf key={i} title={s.title} items={s.items} />
        ))}
      <Shelf
        title="Similar Artists"
        items={(a.similar || []).map((t) => ({ ...t, kind: "artist" }))}
      />
    </article>
  );
}
