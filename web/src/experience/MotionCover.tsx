import { useOptions } from "@/store/preferences";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { attachHlsClip, type ClipHandle } from "@/lib/hlsClip";
import type { Track } from "@/lib/types";
import { playerStore, usePlayer } from "@/store/player";
import { Art } from "./Music";

export default function MotionCover({track}: {track:Track}) {
  const video = useRef<HTMLVideoElement>(null);
  const [still, setStill] = useState(false);
  const reduced = useReducedMotion();
  const enabled =
    useOptions().liveArtwork &&
    !reduced;
  const { data } = useQuery({
    queryKey: [
      "apple-motion-v3",
      track.id,
      track.title,
      track.artists.join("|"),
      track.album,
    ],
    queryFn: ({ signal }) => api.appleMotion(track, signal),
    enabled,
    staleTime: 86400000,
  });
  const { playing } = usePlayer();
  const src = enabled && !still ? data?.url : null;
  useEffect(() => {
    const el = video.current;
    if (!el || !src) return;
    let live = true;
    let clip: ClipHandle | null = null;
    void attachHlsClip(el,src).then(handle => {
      if (!live) return handle?.destroy();
      clip = handle;
      if (!clip) setStill(true);
      else if (playerStore.playing) void el.play().catch(()=>{});
    }).catch(()=>{ if(live) setStill(true); });
    return () => { live=false; clip?.destroy(); el.pause(); };
  },[src]);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (playing) void el.play().catch(()=>{});
    else el.pause();
  },[src,playing]);
  return <>
    <Art item={track} size={900}/>
    {src && <video ref={video} muted playsInline loop data-art-ready="false"
      onLoadedData={e=>{e.currentTarget.dataset.artReady="true";}}
      onError={()=>setStill(true)}/>}
  </>;
}
