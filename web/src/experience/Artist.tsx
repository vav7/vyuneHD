import { sizedBanner } from "@/lib/artwork";
import { createPortal } from "react-dom";
import { useIsPresent } from "motion/react";
import { ArtistPlane } from "./BannerFilm";
import { useState, useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Info, X, ChevronDown,
  Star,
  Play,
  Shuffle,
  Radio,
  ChevronLeft,
} from "@/components/icons/SfIcons";
import { api, proxiedImg } from "@/lib/api";

import { Art, go, Shelf, Tracks } from "./Music";
import { playerStore } from "@/store/player";
import { tap } from "./haptics";

import { Skeleton } from "./Skeleton";
import { PageArtwork } from "./Ambient";

export function Artist({ id }: { id: string }) {
  const info = useRef<HTMLDialogElement>(null);
  const present = useIsPresent();
  const plane = document.getElementById("artist-plane");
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
  const [phone, setPhone] = useState(() => matchMedia("(max-width:639px)").matches);
  useLayoutEffect(() => {
    const media = matchMedia("(max-width:639px)");
    const update = () => setPhone(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const clip = (phone && photo?.portraitMotion) || photo?.wideMotion || photo?.motion;
  const src = [
    phone && photo?.portraitMotion ? photo.portraitPreview : photo?.widePreview || photo?.preview,
    photo?.wide,
    !a?.portrait ? a?.thumb : undefined,
    photo?.banner,
    photo?.hero,
    a?.thumb,
  ]
    .flatMap((s) => (s ? [sizedBanner(s, width), s, proxiedImg(s)] : []))
    .find((s) => !failed.includes(s));

  const portraits = useQuery({
    queryKey: ["artist-images", a?.name],
    queryFn: ({ signal }) => api.artistImages(a!.name, signal),
    enabled: !!a?.name,
    staleTime: 86400000,
    retry: false,
  });
  const portrait = [
    ...(portraits.data?.images || []),
    photo?.preview,
    a?.portrait ? a.thumb : undefined,
  ].find(
    (url) =>
      url &&
      !failed.includes(url) &&
      src?.split(/[=?]/)[0] !== url.split(/[=?]/)[0],
  );
  if (!a)
    return artist.isError ? (
      <button onClick={() => artist.refetch()}>
        Artist unavailable. Retry
      </button>
    ) : (
      <Skeleton />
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
      a.listeners && a.listeners + " monthly listeners",
      a.subscribers && a.subscribers + " subscribers",
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <article className="artist-page">
      <PageArtwork src={src} />
      <header
        className="artist-banner" data-motion={!!clip}
        data-portrait={
          !photo?.wide &&
          !photo?.wideMotion &&
          (a.portrait || !a.thumb) &&
          (photo?.bannerAspect || photo?.heroAspect || 1) < 1.4
        }
      >
        {src && (!clip || !plane) && (
          <img
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            alt=""
            src={src}
            onError={() => setFailed((old) => [...old, src])}
          />
        )}
        {present && plane && clip && createPortal(
          <ArtistPlane src={clip} poster={src}
            onError={() => src && setFailed(old => [...old, src])} />, plane
        )}
        <button
          className="artist-back"
          aria-label="Back"
          onClick={() => (history.state?.vy ? history.back() : go("/"))}
        >
          <ChevronLeft />
        </button>
        {!!songs.length && (
          <div className="artist-extra">
            <button
              className="vy-pane artist-shuffle" aria-label="Shuffle"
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
            <button
              className="vy-pane artist-radio" aria-label="Radio"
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
              <Radio />
            </button>
          </div>
        )}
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
                  ? a.listeners + " monthly listeners"
                  : a.subscribers + " subscribers"}
              </small>
            )}
          </div>
          <div className="artist-actions">
            <button className="artist-info" aria-label="Artist information"
              onClick={() => info.current?.showModal()}><Info /></button>
            {!!songs.length && (
              <>
                <button
                  className="vy-pane artist-play"
                  aria-label="Play"
                  onClick={() => {
                    tap();
                    playerStore.playQueue(songs);
                  }}
                >
                  <Play fill="currentColor" />
                </button>
              </>
            )}
            <button
              className="vy-pane"
              aria-label="Favorite"
              aria-pressed={favorite}
              onClick={() => {
                localStorage.setItem("artist:" + id, favorite ? "0" : "1");
                setFavorite(!favorite);
              }}
            >
              <Star fill={favorite ? "currentColor" : "none"} />
            </button>
          </div>
        </div>
      </header>
      <dialog className="artist-sheet" ref={info} aria-label={"About " + a.name}>
        <button aria-label="Close artist information" onClick={() => info.current?.close()}><X /></button>
        {(portrait || src) && <img alt="" src={portrait || src} />}
        <h2>{a.name}</h2>
        <p>{about}</p>
      </dialog>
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
          <Shelf
            key={i}
            title={s.title}
            items={
              /^(Official Music Videos|Live Performances)$/i.test(s.title)
                ? s.items.map((item) => ({
                    ...item,
                    source: "yt" as const,
                    artists: "artists" in item ? item.artists : [a.name],
                    duration: "duration" in item ? item.duration : 0,
                    isVideo: true,
                    mvVideoId: item.id,
                    isLive: /^Live/i.test(s.title),
                  }))
                : s.items
            }
          />
        ))}
      {(about || Object.keys(a.social || {}).length > 0) && (
        <section className="editorial vy-pane">
          {portrait && (
            <img
              src={portrait}
              alt=""
              loading="lazy"
              onError={() => setFailed((old) => [...old, portrait])}
            />
          )}
          <div>
            <h2>About {a.name}</h2>
            {a.genre && <small>{a.genre}</small>}
            {about && <Biography key={id} text={about} />}
            <div className="bio-socials">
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
                    <SocialIcon label={label} /> @
                    {url.split("/").pop()?.replace(/^@/, "")}
                  </a>
                ))}
            </div>
          </div>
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
// Simple Icons v13 brand paths (CC0)
const paths: Record<string, string> = {
  Instagram:
    "M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077",
  X: "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z",
  TikTok:
    "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z",
  Facebook:
    "M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z",
  Threads:
    "M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221z",
};
function SocialIcon({ label }: { label: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
    >
      <path d={paths[label]} />
    </svg>
  );
}

function Biography({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [expanded, toggle] = useState(false);
  const [height, measure] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current!;
    const observer = new ResizeObserver(() => measure(node.scrollHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, [text]);
  const overflow = height > 97;
  return (
    <button
      className="bio-toggle"
      disabled={!overflow}
      aria-expanded={expanded}
      onClick={() => toggle(!expanded)}
    >
      <span>
        <span><span ref={ref}>{text}</span></span>
      </span>
      {overflow && <strong>{expanded ? "Show less" : "Show more"}</strong>}
    </button>
  );
}
