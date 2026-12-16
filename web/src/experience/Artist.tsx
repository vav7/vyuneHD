import { sizedBanner } from "@/lib/artwork";
import { BannerFilm } from "./BannerFilm";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  Star,
  Play,
  Radio,
  ChevronLeft,
  AtSign,
  Camera,
} from "lucide-react";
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
  const [favorite, setFavorite] = useState(
    () => localStorage.getItem("artist:" + id) === "1",
  );
  const [expanded, setExpanded] = useState(false);
  const width = 1920;
  const src = [
    // Some motion previews include white pillarboxing. Prefer the uncropped photo.
    photo?.wide,
    !a?.portrait ? a?.thumb : undefined,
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
      a.listeners && a.listeners + " monthly audience",
      a.subscribers && a.subscribers + " subscribers",
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <article className="artist-page">
      <div className="artist-wash" aria-hidden="true">
        <canvas key={id} ref={wash} width={96} height={64} />
      </div>
      <header
        className="artist-banner"
        data-portrait={
          !photo?.wide &&
          !photo?.wideMotion &&
          (a.portrait || !a.thumb) &&
          (photo?.bannerAspect || photo?.heroAspect || 1) < 1.4
        }
      >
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
            {photo?.logo && !failed.includes(photo.logo) ? (
              <img
                className="signature"
                src={photo.logo}
                alt={a.name}
                onError={() => setFailed((old) => [...old, photo.logo!])}
              />
            ) : (
              <h1>{a.name}</h1>
            )}
            {(a.listeners || a.subscribers) && (
              <small>
                {a.listeners
                  ? a.listeners + " monthly audience"
                  : a.subscribers + " subscribers"}
              </small>
            )}
          </div>
          <div className="artist-actions">
            {!!songs.length && (
              <>
                <button
                  className="vy-pane"
                  onClick={() => {
                    tap();
                    playerStore.playQueue(songs);
                  }}
                >
                  <Play fill="currentColor" /> Play
                </button>
                <button
                  className="vy-pane"
                  onClick={async () => {
                    if (a.radioId) {
                      const radio = await api
                        .playlist(a.radioId)
                        .catch(() => null);
                      if (radio?.tracks.length) {
                        playerStore.playQueue(radio.tracks);
                        return;
                      }
                    }
                    void playerStore.startRadio(songs[0]);
                  }}
                >
                  <Radio /> Radio
                </button>
              </>
            )}
            <button
              className="vy-pane"
              aria-pressed={favorite}
              onClick={() => {
                localStorage.setItem("artist:" + id, favorite ? "0" : "1");
                setFavorite(!favorite);
              }}
            >
              <Star fill={favorite ? "currentColor" : "none"} /> Favorite
            </button>
            {Object.entries(a.social || {})
              .filter(
                ([label, url]) =>
                  Object.hasOwn(socialHosts, label) &&
                  url.startsWith("https://" + socialHosts[label] + "/"),
              )
              .map(([label, url]) => (
                <a
                  className="vy-pane"
                  key={label}
                  href={url}
                  title={label}
                  target="_blank"
                  rel="noreferrer"
                >
                  <SocialIcon label={label} /> {label}
                </a>
              ))}
          </div>
        </div>
      </header>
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
      <Shelf
        title="Essential Albums"
        items={a.sections?.find((s) => /essential/i.test(s.title))?.items || []}
      />
      <Shelf title="Albums" items={albums} />
      <Shelf title="Singles & EPs" items={singles} />
      {a.sections
        ?.filter((s) => !/^essential|^albums|^singles/i.test(s.title))
        .sort(
          (a, b) =>
            [
              "Featured On",
              "Live Performances",
              "Official Music Videos",
            ].indexOf(b.title) -
            [
              "Featured On",
              "Live Performances",
              "Official Music Videos",
            ].indexOf(a.title),
        )
        .map((s, i) => (
          <Shelf key={i} title={s.title} items={s.items} />
        ))}
      {about && (
        <section className="editorial vy-pane">
          <h2>About {a.name}</h2>
          {a.genre && <small>{a.genre}</small>}
          <details>
            <summary>
              {about.slice(0, 180)}
              {about.length > 180 ? "… MORE" : ""}
            </summary>
            <p>{about}</p>
          </details>
        </section>
      )}
      <Shelf
        title="Fans Might Also Like"
        items={(a.similar || []).map((t) => ({ ...t, kind: "artist" }))}
      />
    </article>
  );
}

const socialHosts: Record<string, string> = {
  Instagram: "instagram.com",
  X: "x.com",
  Threads: "threads.net",
  Facebook: "facebook.com",
  TikTok: "tiktok.com",
};
function SocialIcon({ label }: { label: string }) {
  if (label === "Threads") return <AtSign size={15} />;
  if (label === "Instagram") return <Camera size={15} />;
  const path =
    label === "X"
      ? "M3 3h5l13 18h-5z M21 3l-7 8M10 14l-7 7"
      : label === "Facebook"
        ? "M14 22V14h3l1-4h-4V7q0-2 2-2h2V2h-3q-5 0-5 5v3H7v4h3v8Z"
        : "M13 3h3q1 5 6 5v3q-4 0-6-2v7a6.5 6.5 0 1 1-8-6v3.5a3.2 3.2 0 1 0 5 2.5Z";
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill={label === "X" ? "none" : "currentColor"}
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden
    >
      <path d={path} />
    </svg>
  );
}
