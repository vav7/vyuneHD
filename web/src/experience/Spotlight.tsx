import { albumLink, formatDuration } from "@/components/music/links";
import { go } from "./navigate";
import { sizedBanner } from "@/lib/artwork";
import { RailControls } from "./RailControls";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AudioLines, Play } from "@/components/icons/SfIcons";
import { api } from "@/lib/api";
import type { Track } from "@/lib/types";
import { playerStore } from "@/store/player";
import { Credits, Art } from "./Music";
import { tap } from "./haptics";
import { useArtworkColor } from "@/lib/artworkColor";

function Feature({ tracks, index }: { tracks: Track[]; index: number }) {
  const track = tracks[index];
  const artist = track.artists[0];
  const node = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(index < 2);
  const palette = useArtworkColor(visible ? track.thumb : undefined);
  const [loaded, setLoaded] = useState("");
  useEffect(() => {
    if (visible || !node.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setVisible(true);
    });
    observer.observe(node.current);
    return () => observer.disconnect();
  }, [visible]);
  const { data } = useQuery({
    queryKey: ["artist-photo", artist],
    queryFn: ({ signal }) => api.appleArtist(artist, signal),
    enabled: visible && !!artist,
    staleTime: (q) => (q.state.data?.transient ? 0 : 86400000),
    refetchInterval: (q) =>
      q.state.data?.transient && q.state.dataUpdateCount < 5 ? 1500 : false,
    retry: false,
  });
  const picture = sizedBanner(
    data?.wide || data?.widePreview || ((data?.bannerAspect || 0) >= 1.45 ? data?.banner : "") || "",
    960,
  );
  const portrait = !!picture && loaded === picture;
  const duration = formatDuration(track.duration);
  const colors = palette?.palette;
  return (
    <div ref={node} className="vy-feature" style={{
      "--art-tone": colors?.[0] ?? palette?.background ?? "#888",
      "--art-mid": colors?.[1] ?? "#444",
      "--art-shadow": colors?.[3] ?? "#202024",
    } as React.CSSProperties}>
      <div className="vy-scene" data-portrait={portrait}>
        {visible && !portrait && (
          <span className="feature-sleeve" aria-hidden="true">
            <Art item={track} size={520} />
          </span>
        )}
        {picture && visible && (
          <img
            className="vy-portrait"
            fetchPriority={index < 2 ? "high" : "auto"}
            referrerPolicy="no-referrer"
            alt=""
            src={picture}
            data-ready={portrait}
            onLoad={({currentTarget: img}) => {
              if (img.naturalWidth >= img.naturalHeight * 1.45) setLoaded(picture);
            }}
          />
        )}
        <span className="vy-eyebrow">
          <AudioLines size={16} /> Chart spotlight · {String(index + 1).padStart(2, "0")}
        </span>
        <div className="feature-credit">
          <strong>
            <a href={albumLink(track)} title={track.title} onClick={event => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              go(albumLink(track));
            }}>{track.title}</a>
          </strong>
          <span className="vy-byline"><Credits track={track} /></span>
        </div>
        <button className="feature-action" aria-label={"Play " + track.title}
          onClick={() => { tap(); playerStore.playQueue(tracks, index); }}>
          <span className="vy-feature-play"><Play /></span>
          {duration && <span className="feature-duration">{duration}</span>}
        </button>
        {portrait && <span className="vy-inset"><Art item={track} size={212} /></span>}
      </div>
    </div>
  );
}
export function Spotlight({ tracks }: { tracks: Track[] }) {
  const list = useRef<HTMLDivElement>(null);
  if (!tracks.length) return null;
  return (
    <section className="vy-spotlight" aria-label="Featured music">
      <div className="vy-rail" ref={list}>
        {tracks.slice(0, 6).map((t, i) => (
          <Feature key={t.id + i} tracks={tracks} index={i} />
        ))}
      </div>
      <RailControls rail={list} title="features" />
    </section>
  );
}
