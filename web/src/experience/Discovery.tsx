import { useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Shelf } from "./Music";

export function Discovery() {
  const [mood, setMood] = useState("");
  const feed = useQuery({
    queryKey: ["discovery", mood],
    queryFn: ({ signal }) => api.discovery(mood, signal),
    staleTime: 600000,
    placeholderData: keepPreviousData,
    retry: 1,
  });
  const base = useQuery({
    enabled: !!mood,
    queryKey: ["discovery", ""],
    queryFn: ({ signal }) => api.discovery("", signal),
    staleTime: 600000,
  });
  const filters = base.data?.filters || feed.data?.filters || [];
  if (!filters.length && !feed.isError && !feed.data?.rows?.length) return null;
  return (
    <section className="discovery" aria-label="Discover music">
      <h2>Discover</h2>
      <div className="choices" role="group" aria-label="Music by mood">
        {["", ...filters].map((f) => (
          <button
            key={f}
            aria-pressed={f === mood}
            onClick={(event) => {
              setMood(f);
              event.currentTarget.scrollIntoView({
                inline: "nearest",
                block: "nearest",
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "instant"
                  : "smooth",
              });
            }}
          >
            {f || "All Music"}
          </button>
        ))}
      </div>
      <div aria-busy={feed.isPlaceholderData}>
        {feed.isError ? (
          <button onClick={() => feed.refetch()}>Retry this selection</button>
        ) : (
          feed.data?.rows?.map((r, i) => (
            <Shelf key={r.title + i} title={r.title} items={r.items} />
          ))
        )}
      </div>
    </section>
  );
}
