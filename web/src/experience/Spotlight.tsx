import { albumLink } from "@/components/music/links";
import { go } from "./navigate";
import { sizedBanner } from "@/lib/artwork";
import { RailControls } from "./RailControls";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play } from "@/components/icons/SfIcons";
import { api } from "@/lib/api";
import type { Track } from "@/lib/types";
import { playerStore } from "@/store/player";
import { Credits,hoverWarm, Art } from "./Music";
import { tap } from "./haptics";
import { useArtworkColor } from "@/lib/artworkColor";

function Feature({ tracks, index }: { tracks: Track[]; index: number }) {
  const track = tracks[index];
  const artist = track.artists[0];
  // Give the first play target a head start without warming the entire rail.
  useEffect(() => {
    if (index || document.hidden || playerStore.current ||
        (navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData ||
        matchMedia("(prefers-reduced-data: reduce)").matches) return;
    playerStore.prefetch(track,true);
  }, [index,track.id]);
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
    data?.wide || data?.hero || data?.banner || data?.widePreview || "",
    960,
  );
  return (
    <div ref={node} className="vy-feature" style={{ "--art-tone": palette?.palette?.[0] || palette?.background || "#303034" } as React.CSSProperties} {...hoverWarm(track)}>
      <button
        className="feature-action"
        aria-label={"Play " + track.title}
        onClick={() => {
          tap();
          playerStore.playQueue(tracks, index);
        }}
      ><span className="feature-cta"><Play fill="currentColor" />Play</span></button>
      <span className="vy-eyebrow">Chart spotlight · No. {index + 1}</span>
      <strong><a href={albumLink(track)} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        go(albumLink(track));
      }}>{track.title}</a></strong>
      <span className="vy-byline">
        <Credits track={track}/>
      </span>
      <span
        className="vy-scene"
        data-portrait={!!picture && loaded === picture}
      >
        {visible && <Art item={track} size={960} />}
        {picture && visible && (
          <img
            className="vy-portrait"
            fetchPriority={index < 2 ? "high" : "auto"}
            referrerPolicy="no-referrer"
            alt=""
            src={picture}
            data-ready={loaded === picture}
            onLoad={() => setLoaded(picture)}
          />
        )}
        <span className="vy-feature-play">
          <Play fill="currentColor" />
        </span>
        {picture && loaded === picture && (
          <span className="vy-inset">
            <Art item={track} size={520} />
          </span>
        )}
      </span>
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
