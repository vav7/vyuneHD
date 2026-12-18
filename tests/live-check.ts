import { chromium } from "playwright";
// Opt-in network test. Only log status codes, clocks and byte ranges.
const base = process.env.VYUNE_URL || "http://127.0.0.1:3000";
let failed = false;
const b = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"],
});
const p = await b.newPage({ serviceWorkers: "block" });
await p.goto(base + "/search", { waitUntil: "domcontentloaded" });
const api = async (path: string) =>
  (await p.request.get(base + "/api/" + path)).json();
const playlist = await api("playlist?id=PL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM");
console.log(playlist.title, playlist.subtitle);
if (
  !playlist.tracks?.slice(0, 3).every((t) => t.playlistItem) ||
  playlist.tracks.length < 3
)
  throw Error("Missing YouTube playlist row identity");
const regular = await Promise.all(
  ["Blinding Lights", "Shape of You", "Levitating"].map(
    async (q) => (await api("search?q=" + encodeURIComponent(q))).results[0],
  ),
);
for (const [i, t] of [
  ...regular,
  ...playlist.tracks.slice(0, 3),
  ...["kJQP7kiw5Fk", "JGwWNGJdvx8", "09R8_2nJtjg"].map((id) => ({
    id,
    title: id,
  })),
].entries()) {
  const status = new Set<number>();
  const listen = (r: any) => {
    if (/\/api\/(media|video\/|stream)/.test(r.url())) status.add(r.status());
  };
  p.on("response", listen);
  const result = await p.evaluate(
    async ({ t, i }) => {
      const video = i >= 6;
      const start = performance.now();
      let source = "YT video";
      const m = document.createElement(video ? "video" : "audio");
      m.muted = true;
      document.body.append(m);
      const out: any = {};
      const wait = async (test: () => boolean) => {
        const until = performance.now() + 15000;
        while (!test()) {
          if (m.error || performance.now() > until)
            throw Error(m.error?.code + " timeout/error");
          await new Promise((r) => setTimeout(r, 30));
        }
      };
      try {
        if (video) m.src = "/api/video/" + t.id;
        else {
          const r = await fetch(
            "/api/stream?" +
              new URLSearchParams({
                id: t.id,
                title: t.title,
                artist: t.artists.join(", "),
                duration: String(t.duration || ""),
                source: t.source,
                playlist: i >= 3 ? "1" : "0",
                upload: i >= 3 || t.isUpload ? "1" : "0",
              }),
          );
          const j = await r.json();
          if (!r.ok) return { error: r.status };
          source = j.source;
          m.src = j.proxy || j.url;
        }
        out.source = source;
        void m.play().catch(() => {});
        await wait(() => m.currentTime > 0.04);
        out.ms = Math.round(performance.now() - start);
        if (video) {
          for (const offset of [16777216, 22020096]) {
            const r = await fetch(m.src, {
              headers: { Range: "bytes=" + offset + "-" + (offset + 262143) },
            });
            const range = r.headers.get("content-range");
            const bytes = (await r.arrayBuffer()).byteLength;
            out[offset] = [r.status, range, bytes];
            if (
              r.status !== 206 ||
              !range?.startsWith(
                "bytes " + offset + "-" + (offset + 262143) + "/",
              ) ||
              bytes !== 262144
            )
              throw Error("Invalid video range");
          }
        }
        const pos = m.duration * 0.77;
        m.currentTime = pos;
        await wait(() => !m.seeking && m.currentTime > pos + 0.15);
        out.seek = m.currentTime.toFixed(2);
        m.currentTime = 0;
        await wait(() => !m.seeking && m.currentTime > 0.15);
        out.replay = m.currentTime.toFixed(2);
      } catch (e) {
        out.error = String(e).slice(0, 50);
      } finally {
        m.pause();
        m.removeAttribute("src");
        m.load();
        m.remove();
      }
      return out;
    },
    { t, i },
  );
  if (
    result.error ||
    !result.seek ||
    !result.replay ||
    [...status].some((code) => code >= 400)
  )
    failed = true;
  console.log(t.title, JSON.stringify(result), [...status]);
  p.off("response", listen);
}
await b.close();
if (failed) throw Error("Live media check failed");
