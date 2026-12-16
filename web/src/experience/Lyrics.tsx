import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { animate, useReducedMotion } from "motion/react";
import { api } from "@/lib/api";
import type { Track, LyricsLine } from "@/lib/types";
import { playerStore, subscribeProgress } from "@/store/player";
import { tap } from "./haptics";

const splitter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;
function heldText(text: string) {
  // Keep joined scripts and normal phrases in their native shaping run.
  const core = text.trim();
  if (
    !splitter ||
    !core ||
    core.length > 22 ||
    !/^[\p{Script=Latin}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{M}’'-]+$/u.test(
      core,
    )
  )
    return text;
  const start = text.indexOf(core);
  return (
    <>
      {text.slice(0, start)}
      <span data-held="">
        {Array.from(splitter.segment(core), ({ segment, index }) => (
          <span key={index}>{segment}</span>
        ))}
      </span>
      {text.slice(start + core.length)}
    </>
  );
}
function paint(span: HTMLElement, progress: number, reduced: boolean) {
  const fill =
    progress === 0
      ? "-1em"
      : progress === 1
        ? "calc(100% + 1em)"
        : (progress * 100).toFixed(2) + "%";
  if (span.style.getPropertyValue("--sung") === fill) return;
  span.style.setProperty("--sung", fill);
  const energy = reduced ? 0 : Math.sin(Math.PI * progress);
  span.style.setProperty("--energy", energy.toFixed(3));
  const glyphs = span.firstElementChild?.children;
  if (!glyphs) return;
  for (let i = 0; i < glyphs.length; i++) {
    const glyph = glyphs[i] as HTMLElement;
    const local = progress * glyphs.length - i;
    const onset = (0.78 * i) / glyphs.length;
    const lift = reduced
      ? 0
      : Math.sin(
          Math.PI *
            Math.max(
              0,
              Math.min(1, (progress - onset) / Math.min(0.5, 1 - onset)),
            ),
        ) ** 2;
    glyph.style.setProperty(
      "--sung",
      local <= 0 ? "-1em" : local >= 1 ? "calc(100% + 1em)" : local * 100 + "%",
    );
    glyph.style.transform =
      lift > 0.001
        ? "translateY(" +
          (-0.078 * lift).toFixed(3) +
          "em) scale(" +
          (1 + 0.036 * lift).toFixed(3) +
          ")"
        : "";
    glyph.style.textShadow =
      lift > 0.01
        ? "0 0 .27em rgb(255 255 255 / " + (0.32 * lift).toFixed(2) + ")"
        : "";
  }
}
const Line = memo(function Line({
  line,
  index,
  current,
  distance,
  synced,
  onSeek,
}: {
  line: LyricsLine;
  index: number;
  current: boolean;
  distance: number;
  synced: boolean;
  onSeek: (i: number, ms: number) => void;
}) {
  return (
    <button
      aria-current={current}
      dir={line.direction || "auto"}
      data-duet={line.oppositeTurn || undefined}
      disabled={!synced}
      onClick={() => onSeek(index, line.timestamp)}
      data-distance={distance}
    >
      {line.text.map((word, k) => (
        <span
          key={k}
          data-word={line.isWordSynced && line.text.length > 1 ? "" : undefined}
        >
          {line.isWordSynced &&
          line.text.length > 1 &&
          word.endtime - word.timestamp >= 850
            ? heldText(word.text)
            : word.text}
        </span>
      ))}
      {!!line.backgroundText?.length && (
        <small className="lyric-harmony">
          {line.backgroundText.map((part) => part.text).join("")}
        </small>
      )}
      {line.translation && <small>{line.translation}</small>}
    </button>
  );
});

function Waterfall({
  lines,
  synced,
}: {
  lines: LyricsLine[];
  synced: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [manual, setManual] = useState(false);
  const timer = useRef<number>(0);
  const reduced = useReducedMotion();
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!synced) return;
    let last = -2;
    let spans: NodeListOf<HTMLElement> | undefined;
    let lastUpdate = -1;
    return subscribeProgress((seconds) => {
      const now = seconds * 1000;
      if (!reduced && lastUpdate >= 0 && Math.abs(now - lastUpdate) < 14)
        return;
      lastUpdate = now;
      let l = 0,
        r = lines.length;
      while (l < r) {
        const mid = (l + r) >> 1;
        if (lines[mid].timestamp <= now) l = mid + 1;
        else r = mid;
      }
      if (last !== l - 1) {
        last = l - 1;
        setActive(last);
        spans =
          viewport.current?.children[last]?.querySelectorAll<HTMLElement>(
            "[data-word]",
          );
      }
      const line = lines[last];
      if (!line?.isWordSynced) return;
      spans?.forEach((span, i) => {
        const word = line.text[i];
        const progress = Math.max(
          0,
          Math.min(
            1,
            (now - word.timestamp) / Math.max(1, word.endtime - word.timestamp),
          ),
        );
        paint(span, progress, !!reduced);
      });
    });
  }, [lines, synced, reduced]);
  useEffect(() => {
    const box = viewport.current;
    const el = box?.children[Math.max(0, active)] as HTMLElement | undefined;
    if (!box || !el || manual || !synced) return;
    const target = el.offsetTop - box.clientHeight * 0.34;
    if (reduced) {
      box.scrollTop = target;
      return;
    }
    // Offset the incoming lines independently so the next phrase follows the lead.
    const distance = target - box.scrollTop;
    const flight: Animation[] = [];
    if (
      active >= 0 &&
      Math.abs(distance) > 4 &&
      Math.abs(distance) < box.clientHeight * 0.8
    ) {
      for (let n = 1; n <= 4; n++) {
        const row = box.children[active + n];
        if (!row) break;
        const offset =
          Math.sign(distance) * Math.min(40, Math.abs(distance) * n * 0.09);
        flight.push(
          row.animate(
            [
              { translate: "0 0" },
              { translate: "0 " + offset + "px", offset: 0.29 },
              { translate: "0 0" },
            ],
            { duration: 440 + 48 * n, easing: "cubic-bezier(.23,.62,.36,1)" },
          ),
        );
      }
    }
    const spring = animate(box.scrollTop, target, {
      type: "spring",
      stiffness: 112,
      damping: 20,
      onUpdate: (y) => {
        box.scrollTop = y;
      },
    });
    return () => {
      spring.stop();
      flight.forEach((anim) => anim.cancel());
    };
  }, [active, manual, reduced, lines, synced]);
  const seek = useCallback((index: number, ms: number) => {
    tap();
    clearTimeout(timer.current);
    playerStore.seek(ms / 1000);
    setManual(false);
    setActive(index);
  }, []);
  function pause() {
    setManual(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setManual(false), 3800);
  }
  return (
    <div
      className="vy-lyrics"
      data-manual={manual}
      ref={viewport}
      onWheel={pause}
      onTouchMove={pause}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) pause();
      }}
      onKeyDown={pause}
    >
      {lines.map((line, i) => (
        <Line
          key={i}
          line={line}
          index={i}
          current={active === i}
          synced={synced}
          onSeek={seek}
          distance={
            synced && !manual
              ? Math.min(4, Math.abs(Math.max(0, active) - i))
              : 0
          }
        />
      ))}
    </div>
  );
}
export function Lyrics({ track }: { track: Track }) {
  const q = useQuery({
    queryKey: ["waterfall-v3", track.source, track.id, track.duration],
    queryFn: ({ signal }) => api.lyrics(track, {}, signal),
    refetchInterval: (query) =>
      query.state.data?.upgrading && query.state.dataUpdateCount < 22
        ? 1200
        : false,
  });
  const sheet = q.data?.primary;
  if (!sheet?.lines.length)
    return (
      <p role="status">
        {q.isPending
          ? "Finding lyrics…"
          : q.isError
            ? "Couldn’t load lyrics."
            : "No lyrics available for this track."}
      </p>
    );
  return (
    <Waterfall
      lines={sheet.lines}
      synced={!sheet.estimated && (sheet.isSynced || sheet.isWordSynced)}
    />
  );
}
