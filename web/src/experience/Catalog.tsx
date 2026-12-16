import { Ambient } from "./Ambient";
import { Discovery } from "./Discovery";
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { GlassButton } from "@/experience/Glass";
import { api } from "@/lib/api";
import { playerStore as p } from "@/store/player";
import { Shelf, Tracks } from "./Music";
import { Spotlight } from "./Spotlight";
function Home() {
  const q = useQuery({
    queryKey: ["home"],
    queryFn: api.home,
    staleTime: 600000,
  });
  if (!q.data)
    return (
      <>
        <h1>Home</h1>
        <Discovery />
        <Status error={q.isError} retry={q.refetch} />
      </>
    );
  const home = q.data;
  const tracks = home.global?.tracks?.length
    ? home.global.tracks
    : home.charts?.tracks || [];
  return (
    <>
      <h1>Home</h1>
      <Ambient src={tracks[0]?.thumb || p.current?.thumb} />
      <Spotlight tracks={tracks} />
      <Discovery />
      <Shelf title="Recently Played" items={p.history.slice(0, 16)} />
      <Shelf
        title="New Releases"
        items={(home.newReleases || []).map((a) => ({ ...a, kind: "album" }))}
      />
      {!!tracks.length && (
        <>
          <h2>
            {home.global?.tracks?.length ? "Global" : "Local"} Top{" "}
            {Math.min(tracks.length, 20)}
          </h2>
          <div className="vy-chart">
            <Tracks tracks={tracks.slice(0, 20)} />
          </div>
        </>
      )}

      <Shelf
        title="Apple Music Essentials"
        items={home.apple?.playlists || []}
      />
      {home.curated?.rows?.map((r) => (
        <Shelf key={r.id} title={r.title} items={r.items} />
      ))}
      {!tracks.length && !home.curated?.rows?.length && (
        <Status error retry={q.refetch} />
      )}
    </>
  );
}
export function Status({
  error,
  retry,
}: {
  error: boolean;
  retry: () => void;
}) {
  return (
    <div role="status" className="vy-empty">
      {error ? (
        <>
          <p>Couldn’t load music.</p>
          <GlassButton
            onClick={() => {
              retry();
            }}
          >
            Try again
          </GlassButton>
        </>
      ) : (
        "Loading music…"
      )}
    </div>
  );
}
const Library = lazy(() => import("./Library"));
export function Catalog({ path }: { path: string }) {
  return path === "/" ? (
    <Home />
  ) : (
    <Suspense fallback={<p>Loading music…</p>}>
      <Library path={path} />
    </Suspense>
  );
}
